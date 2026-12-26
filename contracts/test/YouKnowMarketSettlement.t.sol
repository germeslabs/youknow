// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";
import {IYouKnowMarketTypes} from "../src/interfaces/IYouKnowMarketTypes.sol";
import {IPriceSource} from "../src/interfaces/IPriceSource.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";
import {MockPriceSource} from "./mocks/MockPriceSource.sol";
import {MockReentrantToken} from "./mocks/MockMisbehavingTokens.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @dev Calls `settleRound` again from the ETH refund and accepts the refund only when the market
/// answered that inner call with the reentrancy guard's error.
contract ReentrantSettler {
    YouKnowMarket internal market;
    uint256 internal roundId;
    bool public stoppedByGuard;

    constructor(YouKnowMarket market_) {
        market = market_;
    }

    function settle(uint256 roundId_) external payable {
        roundId = roundId_;
        market.settleRound{value: msg.value}(roundId_, new bytes[](0), new bytes[](0));
    }

    receive() external payable {
        try market.settleRound(roundId, new bytes[](0), new bytes[](0)) {
            revert("reentered");
        } catch (bytes memory reason) {
            require(bytes4(reason) == ReentrancyGuard.ReentrancyGuardReentrantCall.selector, "not the guard");
            // The round is already settled when the refund arrives.
            require(
                uint8(market.getRound(roundId).status) == uint8(IYouKnowMarketTypes.RoundStatus.Settled),
                "refund before state"
            );
            stoppedByGuard = true;
        }
    }
}

/// @dev A keeper that cannot receive ETH.
contract EthRejectingKeeper {
    function settle(YouKnowMarket market, uint256 roundId) external payable {
        market.settleRound{value: msg.value}(roundId, new bytes[](0), new bytes[](0));
    }
}

/// @dev Settlement, reveal, payouts and void: docs/specs/contract.md, sections 2 to 4, 6, 8 and 12.
contract YouKnowMarketSettlementTest is Test, IYouKnowMarketTypes {
    YouKnowMarket internal market;
    MockUSDC internal usdc;
    MockPriceSource internal source;

    address internal organizer = makeAddr("organizer");
    address internal relayer = makeAddr("relayer");
    address internal seller = makeAddr("seller");
    address internal otherSeller = makeAddr("otherSeller");
    address internal buyer = makeAddr("buyer");
    address internal otherBuyer = makeAddr("otherBuyer");
    address internal keeper = makeAddr("keeper");

    bytes32 internal constant ETH = keccak256("ETH/USD");
    bytes32 internal constant BTC = keccak256("BTC/USD");
    bytes32 internal constant USD = bytes32(0);
    bytes32 internal constant SALT = keccak256("salt");

    uint64 internal constant DURATION = 55 minutes;
    uint64 internal constant REVEAL_WINDOW = 1 hours;
    uint64 internal constant VOID_DELAY = 6 hours;

    uint256 internal constant PRICE = 10_000_000; // 10 USDC
    uint256 internal constant PER_COPY = 16_000_000; // collateral of one copy
    int64 internal constant P0 = 2_000e8; // a start price

    uint64 internal start;
    uint64 internal end;

    function setUp() public {
        vm.warp(1_800_000_000);
        usdc = new MockUSDC();
        source = new MockPriceSource();
        vm.prank(organizer);
        market = new YouKnowMarket(address(usdc), address(source), relayer);

        address[4] memory participants = [seller, otherSeller, buyer, otherBuyer];
        for (uint256 i = 0; i < participants.length; ++i) {
            usdc.mint(participants[i], 1_000_000_000);
            vm.prank(participants[i]);
            usdc.approve(address(market), type(uint256).max);
        }
        vm.deal(keeper, 10 ether);
        start = uint64(block.timestamp) + 5 minutes;
        end = start + DURATION;
    }

    // ------------------------------------------------------------ Helpers

    function _assets(uint256 count) internal pure returns (bytes32[] memory assets) {
        assets = new bytes32[](count);
        for (uint256 i = 0; i < count; ++i) {
            assets[i] = keccak256(abi.encode("feed", i));
        }
    }

    function _open(uint256 assetCount, bytes32 benchmark) internal returns (uint256 roundId) {
        vm.prank(organizer);
        roundId = market.openRound(start, DURATION, _assets(assetCount), benchmark, REVEAL_WINDOW, VOID_DELAY);
    }

    function _probs(uint16 probability) internal pure returns (uint16[] memory probs) {
        probs = new uint16[](1);
        probs[0] = probability;
    }

    function _commit(address who, uint256 roundId, uint16[] memory probs, uint256 price, uint256 copies)
        internal
        returns (uint256 entryId)
    {
        bytes32 hash = market.commitHashOf(roundId, who, probs, SALT);
        vm.prank(who);
        entryId = market.commitForecast(roundId, hash, price, price * 16 / 10 * copies);
    }

    function _buy(address who, uint256 entryId) internal {
        vm.prank(who);
        market.buyForecast(entryId);
    }

    function _prices(int64[] memory values, uint64 publishTime) internal pure returns (IPriceSource.Price[] memory p) {
        p = new IPriceSource.Price[](values.length);
        for (uint256 i = 0; i < values.length; ++i) {
            p[i] = IPriceSource.Price({price: values[i], expo: -8, publishTime: publishTime});
        }
    }

    function _values(uint256 count, int64 value) internal pure returns (int64[] memory values) {
        values = new int64[](count);
        for (uint256 i = 0; i < count; ++i) {
            values[i] = value;
        }
    }

    function _settleWith(uint256 roundId, int64[] memory startValues, int64[] memory endValues) internal {
        source.setPrices(start, _prices(startValues, start));
        source.setPrices(end, _prices(endValues, end));
        if (block.timestamp < end) vm.warp(end);
        uint256 fee = source.fee() * 2;
        vm.prank(keeper);
        market.settleRound{value: fee}(roundId, new bytes[](0), new bytes[](0));
    }

    /// Settles a one-asset round where the price went up or not.
    function _settle(uint256 roundId, bool up) internal {
        _settleWith(roundId, _values(1, P0), _values(1, up ? P0 + 1 : P0 - 1));
    }

    function _reveal(uint256 entryId, uint16[] memory probs) internal {
        vm.prank(keeper);
        market.revealForecast(entryId, probs, SALT);
    }

    /// One seller, one buyer, one asset; returns the entry after settlement and reveal.
    function _playRound(uint16 probability, bool up) internal returns (uint256 entryId) {
        uint256 roundId = _open(1, USD);
        entryId = _commit(seller, roundId, _probs(probability), PRICE, 1);
        _buy(buyer, entryId);
        _settle(roundId, up);
        _reveal(entryId, _probs(probability));
    }

    // ------------------------------------------------------------- Settle

    function test_Settle_StoresOutcomesAndEmits() public {
        uint256 roundId = _open(2, USD);
        int64[] memory startValues = _values(2, P0);
        int64[] memory endValues = _values(2, P0);
        endValues[1] = P0 + 1; // only the second asset ended higher

        source.setPrices(start, _prices(startValues, start));
        source.setPrices(end, _prices(endValues, end + 3));
        vm.warp(end + 10);

        vm.expectEmit(address(market));
        emit RoundSettled(roundId, 2, end + 10, end + 10 + REVEAL_WINDOW, startValues, endValues);
        vm.prank(keeper);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));

        Round memory round = market.getRound(roundId);
        assertEq(uint8(round.status), uint8(RoundStatus.Settled));
        assertEq(round.settledAt, end + 10);
        assertEq(round.outcomes, 2);
        assertEq(market.revealDeadline(roundId), end + 10 + REVEAL_WINDOW, "counted from settlement");
    }

    function test_Settle_RejectsUnknownEarlyAndRepeated() public {
        vm.expectRevert(UnknownRound.selector);
        market.settleRound(1, new bytes[](0), new bytes[](0));

        uint256 roundId = _open(1, USD);
        vm.warp(end - 1);
        vm.expectRevert(RoundNotEnded.selector);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));

        _settle(roundId, true);
        vm.expectRevert(RoundNotOpen.selector);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
    }

    /// A tie in price counts as "not higher".
    function test_Settle_TieIsNotHigher() public {
        uint256 roundId = _open(1, USD);
        _settleWith(roundId, _values(1, P0), _values(1, P0));
        assertEq(market.getRound(roundId).outcomes, 0);
    }

    /// With baskets of 9 and 16 assets, outcomes at index 8 and above land in their own bits.
    function test_Settle_OutcomeBitsAboveSeven() public {
        uint256 roundId = _open(9, USD);
        int64[] memory endValues = _values(9, P0);
        endValues[8] = P0 + 1;
        _settleWith(roundId, _values(9, P0), endValues);
        assertEq(market.getRound(roundId).outcomes, 1 << 8);

        start = uint64(block.timestamp) + 5 minutes;
        end = start + DURATION;
        roundId = _open(16, USD);
        endValues = _values(16, P0);
        endValues[0] = P0 + 1;
        endValues[15] = P0 + 1;
        _settleWith(roundId, _values(16, P0), endValues);
        assertEq(market.getRound(roundId).outcomes, (1 << 15) | 1);
    }

    /// With another benchmark the asset must beat it, and the benchmark's prices come last.
    function test_Settle_AgainstAnotherBenchmark() public {
        uint256 roundId = _open(2, BTC);
        int64[] memory startValues = new int64[](3);
        startValues[0] = 100e8;
        startValues[1] = 100e8;
        startValues[2] = 50_000e8;
        int64[] memory endValues = new int64[](3);
        endValues[0] = 111e8; // +11%, beats the benchmark
        endValues[1] = 109e8; // +9%, rises but loses to the benchmark
        endValues[2] = 55_000e8; // benchmark +10%

        source.setPrices(start, _prices(startValues, start));
        source.setPrices(end, _prices(endValues, end));
        vm.warp(end);

        vm.expectEmit(address(market));
        emit RoundSettled(roundId, 1, end, end + REVEAL_WINDOW, startValues, endValues);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
        assertEq(market.getRound(roundId).outcomes, 1);
    }

    /// The largest prices the oracle can return do not overflow the comparison.
    function test_Settle_LargestPricesDoNotOverflow() public {
        uint256 roundId = _open(1, BTC);
        int64[] memory startValues = _values(2, type(int64).max - 1);
        int64[] memory endValues = _values(2, type(int64).max - 1);
        endValues[0] = type(int64).max;
        _settleWith(roundId, startValues, endValues);
        assertEq(market.getRound(roundId).outcomes, 1);
    }

    function test_Settle_ChargesTheFeeAndReturnsTheExcess() public {
        source.setFee(0.01 ether);
        uint256 roundId = _open(1, USD);
        source.setPrices(start, _prices(_values(1, P0), start));
        source.setPrices(end, _prices(_values(1, P0 + 1), end));
        vm.warp(end);

        vm.prank(keeper);
        vm.expectRevert(InsufficientFee.selector);
        market.settleRound{value: 0.02 ether - 1}(roundId, new bytes[](0), new bytes[](0));

        uint256 before = keeper.balance;
        vm.prank(keeper);
        market.settleRound{value: 1 ether}(roundId, new bytes[](0), new bytes[](0));
        assertEq(keeper.balance, before - 0.02 ether, "only the fee is spent");
        assertEq(address(source).balance, 0.02 ether);
        assertEq(address(market).balance, 0);
    }

    /// Reentry through the ETH refund in `settleRound` is stopped by the guard, not by the round's status.
    function test_Settle_RejectsReentryThroughTheRefund() public {
        uint256 roundId = _open(1, USD);
        source.setPrices(start, _prices(_values(1, P0), start));
        source.setPrices(end, _prices(_values(1, P0 + 1), end));
        vm.warp(end);

        ReentrantSettler attacker = new ReentrantSettler(market);
        vm.deal(address(this), 1 ether);
        attacker.settle{value: 1 ether}(roundId);
        assertTrue(attacker.stoppedByGuard(), "the inner call met the guard");
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Settled));
    }

    /// A caller that cannot take the excess back does not settle the round; with the exact fee it does.
    function test_Settle_RevertsWhenTheExcessCannotBeReturned() public {
        source.setFee(0.01 ether);
        uint256 roundId = _open(1, USD);
        source.setPrices(start, _prices(_values(1, P0), start));
        source.setPrices(end, _prices(_values(1, P0 + 1), end));
        vm.warp(end);

        EthRejectingKeeper rejecting = new EthRejectingKeeper();
        vm.deal(address(this), 1 ether);
        vm.expectRevert(EthRefundFailed.selector);
        rejecting.settle{value: 0.02 ether + 1}(market, roundId);
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Open));

        rejecting.settle{value: 0.02 ether}(market, roundId);
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Settled));
        assertEq(address(market).balance, 0);
    }

    /// Checks run in the order of the specification when two of them fail at once.
    function test_Order_SettlementChecks() public {
        // A feed with a bad price and a changed exponent is reported for the price.
        uint256 roundId = _open(1, USD);
        IPriceSource.Price[] memory startPrices = _prices(_values(1, P0), start);
        IPriceSource.Price[] memory endPrices = _prices(_values(1, 0), end);
        endPrices[0].expo = -6;
        source.setPrices(start, startPrices);
        source.setPrices(end, endPrices);
        vm.warp(end);
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 0));
        market.settleRound(roundId, new bytes[](0), new bytes[](0));

        // The same for a price published too early.
        endPrices = _prices(_values(1, P0), end - 1);
        endPrices[0].expo = -6;
        source.setPrices(end, endPrices);
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 0));
        market.settleRound(roundId, new bytes[](0), new bytes[](0));

        // A wrong number of prices at the start alone is bad oracle data.
        source.setPrices(start, _prices(_values(2, P0), start));
        source.setPrices(end, _prices(_values(1, P0), end));
        vm.expectRevert(BadOracleData.selector);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
    }

    function test_Order_RevealMarkAndRefundChecks() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(6_000), PRICE, 1);
        uint256 otherEntry = _commit(otherSeller, roundId, _probs(6_000), PRICE, 1);
        _buy(buyer, entryId);

        // Someone who did not buy is told so before "not claimable yet".
        vm.prank(otherBuyer);
        vm.expectRevert(NotBuyer.selector);
        market.claimRefund(entryId);

        _settle(roundId, true);
        _reveal(entryId, _probs(6_000));

        // A scored entry is reported as scored while the reveal window is still open.
        vm.expectRevert(AlreadyScored.selector);
        market.markUnrevealed(entryId);

        // After the deadline a forecast of the wrong length is rejected for the deadline.
        vm.warp(market.revealDeadline(roundId));
        vm.expectRevert(RevealWindowClosed.selector);
        market.revealForecast(otherEntry, new uint16[](2), SALT);
    }

    /// A token that calls back during a payout cannot enter any function that changes state,
    /// and every claim function closes the door behind it. The token calls back once per transfer.
    function test_Claim_RejectsReentryThroughTheToken() public {
        MockReentrantToken token = new MockReentrantToken();
        vm.prank(organizer);
        YouKnowMarket other = new YouKnowMarket(address(token), address(source), relayer);
        vm.prank(organizer);
        uint256 roundId = other.openRound(start, DURATION, _assets(1), USD, REVEAL_WINDOW, VOID_DELAY);
        vm.startPrank(seller);
        uint256 entryId =
            other.commitForecast(roundId, other.commitHashOf(roundId, seller, _probs(6_000), SALT), PRICE, PER_COPY);
        vm.stopPrank();
        vm.prank(buyer);
        other.buyForecast(entryId);

        source.setPrices(start, _prices(_values(1, P0), start));
        source.setPrices(end, _prices(_values(1, P0 + 1), end));
        vm.warp(end);
        other.settleRound(roundId, new bytes[](0), new bytes[](0));
        other.revealForecast(entryId, _probs(6_000), SALT);

        bytes[] memory inner = new bytes[](8);
        inner[0] = abi.encodeCall(YouKnowMarket.settleRound, (roundId, new bytes[](0), new bytes[](0)));
        inner[1] = abi.encodeCall(YouKnowMarket.voidRound, (roundId));
        inner[2] = abi.encodeCall(YouKnowMarket.revealForecast, (entryId, _probs(6_000), SALT));
        inner[3] = abi.encodeCall(YouKnowMarket.markUnrevealed, (entryId));
        inner[4] = abi.encodeCall(YouKnowMarket.claimRefund, (entryId));
        inner[5] = abi.encodeCall(YouKnowMarket.claimRefundFor, (entryId, buyer));
        inner[6] = abi.encodeCall(YouKnowMarket.claimPayout, (entryId));
        inner[7] = abi.encodeCall(YouKnowMarket.claimPayoutFor, (entryId));
        for (uint256 i = 0; i < inner.length; ++i) {
            token.setCallback(inner[i]);
            vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
            other.claimRefundFor(entryId, buyer);
        }

        // Each claim function is tried as the outer call, with an inner call that would otherwise succeed.
        token.setCallback(abi.encodeCall(YouKnowMarket.claimRefundFor, (entryId, buyer)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        other.claimPayoutFor(entryId);
        vm.prank(seller);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        other.claimPayout(entryId);

        token.setCallback(abi.encodeCall(YouKnowMarket.claimPayoutFor, (entryId)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        other.claimRefundFor(entryId, buyer);
        vm.prank(buyer);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        other.claimRefund(entryId);

        assertEq(other.escrowed(), PRICE + PER_COPY, "nothing was paid");
    }

    /// The market asks the oracle for the basket and then the benchmark, passes each moment its own
    /// update data, and pays each call its own fee.
    function test_Settle_AsksTheOracleForItsFeedsDataAndFees() public {
        source.setFee(0.01 ether);
        source.setFeePerByte(1 gwei);
        uint256 roundId = _open(2, BTC);
        source.setPrices(start, _prices(_values(3, P0), start));
        source.setPrices(end, _prices(_values(3, P0), end));
        vm.warp(end);

        bytes[] memory startData = new bytes[](1);
        startData[0] = hex"01";
        bytes[] memory endData = new bytes[](2);
        endData[0] = hex"0203";
        endData[1] = hex"04";
        uint256 startFee = 0.01 ether + 1 gwei;
        uint256 endFee = 0.01 ether + 3 gwei;

        uint256 before = keeper.balance;
        vm.prank(keeper);
        market.settleRound{value: 1 ether}(roundId, startData, endData);
        assertEq(keeper.balance, before - startFee - endFee, "both fees and nothing more");

        bytes32[] memory feeds = new bytes32[](3);
        feeds[0] = _assets(2)[0];
        feeds[1] = _assets(2)[1];
        feeds[2] = BTC;

        assertEq(source.requestCount(), 2);
        MockPriceSource.Request memory atStart = source.request(0);
        assertEq(atStart.feedIds, feeds);
        assertEq(atStart.timestamp, start);
        assertEq(atStart.dataHash, keccak256(abi.encode(startData)));
        assertEq(atStart.paid, startFee);
        MockPriceSource.Request memory atEnd = source.request(1);
        assertEq(atEnd.feedIds, feeds);
        assertEq(atEnd.timestamp, end);
        assertEq(atEnd.dataHash, keccak256(abi.encode(endData)));
        assertEq(atEnd.paid, endFee);
    }

    /// Against the dollar the market asks for the basket only.
    function test_Settle_AsksForNoBenchmarkFeedAgainstTheDollar() public {
        uint256 roundId = _open(2, USD);
        _settleWith(roundId, _values(2, P0), _values(2, P0));
        assertEq(source.request(0).feedIds, _assets(2));
        assertEq(source.request(1).feedIds, _assets(2));
    }

    function test_Settle_RejectsWrongNumberOfPrices() public {
        uint256 roundId = _open(2, USD);
        source.setPrices(start, _prices(_values(2, P0), start));
        source.setPrices(end, _prices(_values(1, P0), end));
        vm.warp(end);
        vm.expectRevert(BadOracleData.selector);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));

        // A benchmark needs one more price than the basket.
        start = uint64(block.timestamp) + 5 minutes;
        end = start + DURATION;
        roundId = _open(2, BTC);
        source.setPrices(start, _prices(_values(2, P0), start));
        source.setPrices(end, _prices(_values(2, P0), end));
        vm.warp(end);
        vm.expectRevert(BadOracleData.selector);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
    }

    /// A feed that was silent for the whole round would give one price for both moments, and every
    /// forecast "higher" would lose whatever the price did. Such a round is not settled.
    function test_Settle_RejectsAStartPriceFromTheEndOrLater() public {
        uint256 roundId = _open(2, USD);
        vm.warp(end + 10);
        bytes[] memory none = new bytes[](0);

        IPriceSource.Price[] memory startPrices = _prices(_values(2, P0), start);
        startPrices[1].publishTime = end;
        source.setPrices(start, startPrices);
        source.setPrices(end, _prices(_values(2, P0 + 1), end));
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 1));
        market.settleRound(roundId, none, none);

        // One second before the end is a price of its own.
        startPrices[1].publishTime = end - 1;
        source.setPrices(start, startPrices);
        market.settleRound(roundId, none, none);
        assertEq(market.getRound(roundId).outcomes, 3);
    }

    /// The same for the benchmark, the last feed, when one late price answers for both moments.
    function test_Settle_RejectsOneLatePriceForTheBenchmark() public {
        uint256 roundId = _open(1, BTC);
        vm.warp(end + 20);
        IPriceSource.Price[] memory startPrices = _prices(_values(2, P0), start);
        IPriceSource.Price[] memory endPrices = _prices(_values(2, P0 + 1), end);
        startPrices[1] = IPriceSource.Price({price: P0, expo: -8, publishTime: end + 10});
        endPrices[1] = startPrices[1];
        source.setPrices(start, startPrices);
        source.setPrices(end, endPrices);

        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 1));
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Open));
    }

    function test_Settle_RejectsBadPrices() public {
        uint256 roundId = _open(2, USD);
        vm.warp(end);
        bytes[] memory none = new bytes[](0);

        // Not positive, at the start or at the end.
        int64[] memory bad = _values(2, P0);
        bad[1] = 0;
        source.setPrices(start, _prices(bad, start));
        source.setPrices(end, _prices(_values(2, P0), end));
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 1));
        market.settleRound(roundId, none, none);

        bad[1] = -1;
        source.setPrices(start, _prices(_values(2, P0), start));
        source.setPrices(end, _prices(bad, end));
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 1));
        market.settleRound(roundId, none, none);

        // Published before the requested second.
        source.setPrices(start, _prices(_values(2, P0), start - 1));
        source.setPrices(end, _prices(_values(2, P0), end));
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 0));
        market.settleRound(roundId, none, none);

        source.setPrices(start, _prices(_values(2, P0), start));
        source.setPrices(end, _prices(_values(2, P0), end - 1));
        vm.expectRevert(abi.encodeWithSelector(BadOraclePrice.selector, 0));
        market.settleRound(roundId, none, none);

        // A different exponent for the same feed at the start and at the end.
        IPriceSource.Price[] memory endPrices = _prices(_values(2, P0), end);
        endPrices[1].expo = -6;
        source.setPrices(end, endPrices);
        vm.expectRevert(abi.encodeWithSelector(ExpoMismatch.selector, 1));
        market.settleRound(roundId, none, none);
    }

    // --------------------------------------------------------------- Void

    /// Required test 9: without oracle prices everyone gets their money back.
    function test_Void_ReturnsEveryDeposit() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(8_000), PRICE, 2);
        _buy(buyer, entryId);
        uint256 sellerBefore = usdc.balanceOf(seller);
        uint256 buyerBefore = usdc.balanceOf(buyer);

        vm.warp(uint256(end) + VOID_DELAY - 1);
        vm.expectRevert(VoidTooEarly.selector);
        market.voidRound(roundId);

        vm.warp(uint256(end) + VOID_DELAY);
        vm.expectEmit(address(market));
        emit RoundVoided(roundId);
        vm.prank(keeper);
        market.voidRound(roundId);
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Voided));
        assertEq(market.revealDeadline(roundId), 0);

        (bool ready, uint256 amount) = market.claimableRefund(entryId, buyer);
        assertTrue(ready);
        assertEq(amount, PRICE);
        (ready, amount) = market.claimablePayout(entryId);
        assertTrue(ready);
        assertEq(amount, PER_COPY * 2);

        vm.prank(buyer);
        market.claimRefund(entryId);
        vm.prank(seller);
        market.claimPayout(entryId);

        assertEq(usdc.balanceOf(buyer), buyerBefore + PRICE);
        assertEq(usdc.balanceOf(seller), sellerBefore + PER_COPY * 2);
        assertEq(market.escrowed(), 0);
        assertEq(usdc.balanceOf(address(market)), 0);
    }

    function test_Void_RejectsUnknownSettledAndRepeated() public {
        vm.expectRevert(UnknownRound.selector);
        market.voidRound(1);

        uint256 roundId = _open(1, USD);
        vm.warp(uint256(end) + VOID_DELAY);
        market.voidRound(roundId);
        vm.expectRevert(RoundNotOpen.selector);
        market.voidRound(roundId);
        vm.expectRevert(RoundNotOpen.selector);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
    }

    /// Settlement stays possible after the void delay until someone voids.
    function test_Void_SettlementStillWorksAfterTheDelay() public {
        uint256 roundId = _open(1, USD);
        vm.warp(uint256(end) + VOID_DELAY + 1 days);
        _settle(roundId, true);
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Settled));
        vm.expectRevert(RoundNotOpen.selector);
        market.voidRound(roundId);
    }

    // ------------------------------------------------------------- Reveal

    /// Required test 1 and the example of the specification: 10 USDC, 80% on one asset, came true.
    function test_Reveal_ConfidentAndRight() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(8_000), PRICE, 1);
        _buy(buyer, entryId);
        _settle(roundId, true);

        vm.expectEmit(address(market));
        emit ForecastRevealed(roundId, entryId, seller, _probs(8_000), SALT, 8_560_000_000);
        _reveal(entryId, _probs(8_000));

        Entry memory entry = market.getEntry(entryId);
        assertEq(uint8(entry.status), uint8(EntryStatus.Revealed));
        assertEq(entry.score, 8_560_000_000);

        uint256 sellerBefore = usdc.balanceOf(seller);
        uint256 buyerBefore = usdc.balanceOf(buyer);
        vm.prank(buyer);
        market.claimRefund(entryId);
        vm.prank(seller);
        market.claimPayout(entryId);

        assertEq(usdc.balanceOf(buyer), buyerBefore + 1_440_000, "the buyer gets 1.44 back");
        assertEq(usdc.balanceOf(seller), sellerBefore + PER_COPY + 8_560_000, "the seller earns 8.56");
        assertEq(market.escrowed(), 0);
    }

    /// The same forecast, wrong: the buyer gets the price back plus 15.04 from the collateral.
    function test_Reveal_ConfidentAndWrong() public {
        uint256 entryId = _playRound(8_000, false);
        assertEq(market.getEntry(entryId).score, -15_040_000_000);

        uint256 sellerBefore = usdc.balanceOf(seller);
        uint256 buyerBefore = usdc.balanceOf(buyer);
        vm.prank(buyer);
        market.claimRefund(entryId);
        vm.prank(seller);
        market.claimPayout(entryId);

        assertEq(usdc.balanceOf(buyer), buyerBefore + 25_040_000, "10 back and 15.04 from the collateral");
        assertEq(usdc.balanceOf(seller), sellerBefore + PER_COPY - 15_040_000);
        assertEq(market.escrowed(), 0);
    }

    function test_Reveal_FiftyPercentReturnsThePrice() public {
        uint256 entryId = _playRound(5_000, true);
        assertEq(market.getEntry(entryId).score, 0);
        (, uint256 refund) = market.claimableRefund(entryId, buyer);
        (, uint256 payout) = market.claimablePayout(entryId);
        assertEq(refund, PRICE);
        assertEq(payout, PER_COPY);
    }

    /// Required test 2: 95% scores as 80% and 5% as 20%. The event keeps the submitted values.
    function test_Reveal_ClipsForTheScoreOnly() public {
        uint256 roundId = _open(1, USD);
        uint256 high = _commit(seller, roundId, _probs(9_500), PRICE, 1);
        uint256 low = _commit(otherSeller, roundId, _probs(500), PRICE, 1);
        _settle(roundId, true);

        vm.expectEmit(address(market));
        emit ForecastRevealed(roundId, high, seller, _probs(9_500), SALT, 8_560_000_000);
        _reveal(high, _probs(9_500));

        vm.expectEmit(address(market));
        emit ForecastRevealed(roundId, low, otherSeller, _probs(500), SALT, -15_040_000_000);
        _reveal(low, _probs(500));
    }

    /// Required test 5: a forecast shorter or longer than the basket is not revealed.
    function test_Reveal_RejectsWrongLength() public {
        uint256 roundId = _open(2, USD);
        uint16[] memory short = _probs(6_000);
        uint16[] memory long = new uint16[](3);
        long[0] = 6_000;
        long[1] = 6_000;
        long[2] = 6_000;
        uint256 shortEntry = _commit(seller, roundId, short, PRICE, 1);
        uint256 longEntry = _commit(otherSeller, roundId, long, PRICE, 1);
        _settleWith(roundId, _values(2, P0), _values(2, P0 + 1));

        vm.expectRevert(WrongForecastLength.selector);
        market.revealForecast(shortEntry, short, SALT);
        vm.expectRevert(WrongForecastLength.selector);
        market.revealForecast(longEntry, long, SALT);
    }

    function test_Reveal_RejectsWrongForecastOrSalt() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(6_000), PRICE, 1);
        _settle(roundId, true);

        vm.expectRevert(HashMismatch.selector);
        market.revealForecast(entryId, _probs(6_001), SALT);
        vm.expectRevert(HashMismatch.selector);
        market.revealForecast(entryId, _probs(6_000), keccak256("another salt"));
    }

    /// A hash copied from another seller cannot be revealed: the seller's address is part of it.
    function test_Reveal_CopiedHashCannotBeRevealed() public {
        uint256 roundId = _open(1, USD);
        bytes32 hash = market.commitHashOf(roundId, seller, _probs(6_000), SALT);
        vm.prank(otherSeller);
        uint256 copied = market.commitForecast(roundId, hash, PRICE, PER_COPY);
        _settle(roundId, true);

        vm.expectRevert(HashMismatch.selector);
        market.revealForecast(copied, _probs(6_000), SALT);
    }

    function test_Reveal_OnlyBetweenSettlementAndTheDeadline() public {
        vm.expectRevert(UnknownEntry.selector);
        market.revealForecast(1, _probs(6_000), SALT);

        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(6_000), PRICE, 1);
        uint256 lateEntry = _commit(otherSeller, roundId, _probs(6_000), PRICE, 1);

        vm.warp(end);
        vm.expectRevert(RoundNotSettled.selector);
        market.revealForecast(entryId, _probs(6_000), SALT);

        _settle(roundId, true);
        uint64 deadline = market.revealDeadline(roundId);

        vm.warp(deadline - 1);
        _reveal(entryId, _probs(6_000));
        vm.expectRevert(AlreadyScored.selector);
        market.revealForecast(entryId, _probs(6_000), SALT);

        // A reveal at exactly the deadline is rejected.
        vm.warp(deadline);
        vm.expectRevert(RevealWindowClosed.selector);
        market.revealForecast(lateEntry, _probs(6_000), SALT);
    }

    function test_Reveal_RejectedInAVoidedRound() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(6_000), PRICE, 1);
        vm.warp(uint256(end) + VOID_DELAY);
        market.voidRound(roundId);

        vm.expectRevert(RoundNotSettled.selector);
        market.revealForecast(entryId, _probs(6_000), SALT);
        vm.expectRevert(RoundNotSettled.selector);
        market.markUnrevealed(entryId);
    }

    // --------------------------------------------------------- Unrevealed

    /// Required tests 7 and 8.
    function test_MarkUnrevealed_OnlyAfterTheDeadline() public {
        vm.expectRevert(UnknownEntry.selector);
        market.markUnrevealed(1);

        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(8_000), PRICE, 1);
        _buy(buyer, entryId);

        vm.warp(end);
        vm.expectRevert(RoundNotSettled.selector);
        market.markUnrevealed(entryId);

        _settle(roundId, true);
        uint64 deadline = market.revealDeadline(roundId);
        vm.warp(deadline - 1);
        vm.expectRevert(RevealWindowOpen.selector);
        market.markUnrevealed(entryId);

        vm.warp(deadline);
        vm.expectEmit(address(market));
        emit MarkedUnrevealed(roundId, entryId, seller, -16e9);
        vm.prank(keeper);
        market.markUnrevealed(entryId);

        Entry memory entry = market.getEntry(entryId);
        assertEq(uint8(entry.status), uint8(EntryStatus.Unrevealed));
        assertEq(entry.score, -16e9);

        vm.expectRevert(AlreadyScored.selector);
        market.markUnrevealed(entryId);
        vm.expectRevert(AlreadyScored.selector);
        market.revealForecast(entryId, _probs(8_000), SALT);

        uint256 buyerBefore = usdc.balanceOf(buyer);
        uint256 sellerBefore = usdc.balanceOf(seller);
        market.claimRefundFor(entryId, buyer);
        market.claimPayoutFor(entryId);
        assertEq(usdc.balanceOf(buyer), buyerBefore + PRICE + PER_COPY, "the price plus 1.6 of the price");
        assertEq(usdc.balanceOf(seller), sellerBefore, "the whole collateral of the sold copy is lost");
        assertEq(market.escrowed(), 0);
    }

    /// A claim at or after the deadline records the unrevealed score itself and emits both events.
    function test_Claim_AfterTheDeadlineMarksTheEntry() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(8_000), PRICE, 2);
        _buy(buyer, entryId);
        _settle(roundId, true);
        vm.warp(market.revealDeadline(roundId));

        (bool ready, uint256 amount) = market.claimableRefund(entryId, buyer);
        assertTrue(ready, "reported before the score is recorded");
        assertEq(amount, PRICE + PER_COPY);
        (ready, amount) = market.claimablePayout(entryId);
        assertTrue(ready);
        assertEq(amount, PER_COPY, "the collateral of the unsold copy comes back");

        vm.expectEmit(address(market));
        emit MarkedUnrevealed(roundId, entryId, seller, -16e9);
        vm.expectEmit(address(market));
        emit RefundClaimed(roundId, entryId, buyer, PRICE + PER_COPY);
        vm.prank(buyer);
        market.claimRefund(entryId);

        assertEq(uint8(market.getEntry(entryId).status), uint8(EntryStatus.Unrevealed));
        vm.prank(seller);
        market.claimPayout(entryId);
        assertEq(market.escrowed(), 0);
    }

    // ------------------------------------------------------------- Claims

    function test_Claim_NotBeforeTheScore() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(6_000), PRICE, 1);
        _buy(buyer, entryId);

        (bool ready, uint256 amount) = market.claimableRefund(entryId, buyer);
        assertFalse(ready);
        assertEq(amount, 0);
        (ready, amount) = market.claimablePayout(entryId);
        assertFalse(ready);

        // Before settlement, and after it while the forecast is still hidden.
        for (uint256 i = 0; i < 2; ++i) {
            vm.prank(buyer);
            vm.expectRevert(NotClaimableYet.selector);
            market.claimRefund(entryId);
            vm.expectRevert(NotClaimableYet.selector);
            market.claimRefundFor(entryId, buyer);
            vm.prank(seller);
            vm.expectRevert(NotClaimableYet.selector);
            market.claimPayout(entryId);
            vm.expectRevert(NotClaimableYet.selector);
            market.claimPayoutFor(entryId);
            if (i == 0) _settle(roundId, true);
        }
    }

    /// Required test 10: a second claim is rejected.
    function test_Claim_OnlyOnce() public {
        uint256 entryId = _playRound(6_000, true);

        vm.startPrank(buyer);
        market.claimRefund(entryId);
        vm.expectRevert(RefundAlreadyClaimed.selector);
        market.claimRefund(entryId);
        vm.stopPrank();
        vm.expectRevert(RefundAlreadyClaimed.selector);
        market.claimRefundFor(entryId, buyer);
        assertEq(uint8(market.purchaseOf(entryId, buyer)), uint8(PurchaseStatus.Refunded));

        vm.startPrank(seller);
        market.claimPayout(entryId);
        vm.expectRevert(PayoutAlreadyClaimed.selector);
        market.claimPayout(entryId);
        vm.stopPrank();
        vm.expectRevert(PayoutAlreadyClaimed.selector);
        market.claimPayoutFor(entryId);
        assertTrue(market.getEntry(entryId).payoutClaimed);

        (bool ready, uint256 amount) = market.claimableRefund(entryId, buyer);
        assertFalse(ready);
        assertEq(amount, 0);
        (ready, amount) = market.claimablePayout(entryId);
        assertFalse(ready);
        assertEq(amount, 0);
    }

    function test_Claim_RejectsStrangers() public {
        uint256 entryId = _playRound(6_000, true);

        vm.prank(otherBuyer);
        vm.expectRevert(NotBuyer.selector);
        market.claimRefund(entryId);
        vm.expectRevert(NotBuyer.selector);
        market.claimRefundFor(entryId, otherBuyer);
        vm.prank(buyer);
        vm.expectRevert(NotSeller.selector);
        market.claimPayout(entryId);

        vm.expectRevert(UnknownEntry.selector);
        market.claimRefund(99);
        vm.expectRevert(UnknownEntry.selector);
        market.claimRefundFor(99, buyer);
        vm.expectRevert(UnknownEntry.selector);
        market.claimPayout(99);
        vm.expectRevert(UnknownEntry.selector);
        market.claimPayoutFor(99);
        vm.expectRevert(UnknownEntry.selector);
        market.claimableRefund(99, buyer);
        vm.expectRevert(UnknownEntry.selector);
        market.claimablePayout(99);

        (bool ready,) = market.claimableRefund(entryId, otherBuyer);
        assertFalse(ready, "no purchase, nothing to claim");
    }

    /// Payouts triggered by a third party go to the participant, never to the caller.
    function test_Claim_ThirdPartyPaysTheParticipant() public {
        uint256 entryId = _playRound(6_000, true);
        uint256 buyerBefore = usdc.balanceOf(buyer);
        uint256 sellerBefore = usdc.balanceOf(seller);

        vm.startPrank(keeper);
        vm.expectEmit(address(market));
        emit RefundClaimed(1, entryId, buyer, PRICE - 4_240_000);
        market.claimRefundFor(entryId, buyer);
        vm.expectEmit(address(market));
        emit PayoutClaimed(1, entryId, seller, PER_COPY + 4_240_000);
        market.claimPayoutFor(entryId);
        vm.stopPrank();

        assertEq(usdc.balanceOf(keeper), 0);
        assertEq(usdc.balanceOf(buyer), buyerBefore + PRICE - 4_240_000);
        assertEq(usdc.balanceOf(seller), sellerBefore + PER_COPY + 4_240_000);
    }

    /// An unsold entry is paid out right after settlement and can still be scored afterwards.
    function test_Claim_UnsoldEntryBeforeTheDeadline() public {
        uint256 roundId = _open(1, USD);
        uint256 revealedLater = _commit(seller, roundId, _probs(8_000), PRICE, 1);
        uint256 neverRevealed = _commit(otherSeller, roundId, _probs(8_000), PRICE, 1);

        vm.prank(seller);
        vm.expectRevert(NotClaimableYet.selector);
        market.claimPayout(revealedLater);

        _settle(roundId, false);
        (bool ready, uint256 amount) = market.claimablePayout(revealedLater);
        assertTrue(ready, "an unsold entry does not wait for the reveal");
        assertEq(amount, PER_COPY);

        uint256 sellerBefore = usdc.balanceOf(seller);
        vm.prank(seller);
        market.claimPayout(revealedLater);
        market.claimPayoutFor(neverRevealed);
        assertEq(usdc.balanceOf(seller), sellerBefore + PER_COPY, "the whole collateral comes back");
        assertEq(market.escrowed(), 0);

        // The payout did not score the entries.
        assertEq(uint8(market.getEntry(revealedLater).status), uint8(EntryStatus.Committed));
        _reveal(revealedLater, _probs(8_000));
        assertEq(market.getEntry(revealedLater).score, -15_040_000_000);

        vm.warp(market.revealDeadline(roundId));
        market.markUnrevealed(neverRevealed);
        assertEq(market.getEntry(neverRevealed).score, -16e9);
    }

    /// An unsold entry claimed after the deadline is scored as unrevealed and still gets its collateral.
    function test_Claim_UnsoldEntryAfterTheDeadline() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(8_000), PRICE, 1);
        _settle(roundId, true);
        vm.warp(market.revealDeadline(roundId));

        uint256 sellerBefore = usdc.balanceOf(seller);
        vm.expectEmit(address(market));
        emit MarkedUnrevealed(roundId, entryId, seller, -16e9);
        market.claimPayoutFor(entryId);
        assertEq(usdc.balanceOf(seller), sellerBefore + PER_COPY);
        assertEq(uint8(market.getEntry(entryId).status), uint8(EntryStatus.Unrevealed));
    }

    /// A negative score at the price of 5 base units is rounded against the seller and stays in the collateral.
    function test_Claim_RoundingAtTheSmallestPrice() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(8_000), 5, 1);
        _buy(buyer, entryId);
        _settle(roundId, false);
        _reveal(entryId, _probs(8_000));

        // 5 * 1.504 = 7.52: the seller loses 8, the whole collateral of the copy.
        (, uint256 refund) = market.claimableRefund(entryId, buyer);
        (, uint256 payout) = market.claimablePayout(entryId);
        assertEq(refund, 13);
        assertEq(payout, 0);

        market.claimRefundFor(entryId, buyer);
        market.claimPayoutFor(entryId);
        assertEq(market.escrowed(), 0);
        assertEq(usdc.balanceOf(address(market)), 0);
    }

    /// A participant blocked by USDC does not stop the claims of the others.
    function test_Claim_BlockedParticipantDoesNotStopOthers() public {
        uint256 roundId = _open(1, USD);
        uint256 entryId = _commit(seller, roundId, _probs(6_000), PRICE, 2);
        _buy(buyer, entryId);
        _buy(otherBuyer, entryId);
        _settle(roundId, true);
        _reveal(entryId, _probs(6_000));

        usdc.setBlocked(buyer, true);
        vm.expectRevert(abi.encodeWithSelector(MockUSDC.Blocked.selector, buyer));
        market.claimRefundFor(entryId, buyer);

        market.claimRefundFor(entryId, otherBuyer);
        market.claimPayoutFor(entryId);
        assertEq(market.escrowed(), PRICE - 4_240_000, "only the blocked buyer's refund is left");

        usdc.setBlocked(buyer, false);
        market.claimRefundFor(entryId, buyer);
        assertEq(market.escrowed(), 0);
    }

    // --------------------------------------------------------------- Read

    function test_Read_RevealDeadlineIsZeroUntilSettled() public {
        assertEq(market.revealDeadline(1), 0);
        uint256 roundId = _open(1, USD);
        assertEq(market.revealDeadline(roundId), 0);
    }

    // --------------------------------------------------------------- Fuzz

    address[] internal fuzzBuyers;

    /// Required test 10: for any forecast, outcome, ending and order of claims, payouts equal deposits
    /// and the escrow ends at zero.
    function testFuzz_PayoutsEqualDeposits(
        uint16[4] memory rawProbs,
        uint8 assetSeed,
        uint16 outcomeSeed,
        uint64 priceSeed,
        uint8 buyerSeed,
        uint8 endingSeed,
        uint256 orderSeed
    ) public {
        uint256 price = bound(uint256(priceSeed), 1, 20_000_000) * 5;
        uint16[] memory probs = new uint16[](bound(assetSeed, 1, 4));
        for (uint256 i = 0; i < probs.length; ++i) {
            probs[i] = rawProbs[i];
        }

        uint256 roundId = _open(probs.length, USD);
        usdc.mint(seller, price * 8);
        uint256 entryId = _commit(seller, roundId, probs, price, 4);
        uint256 deposits = price * 16 / 10 * 4 + price * _fuzzBuy(entryId, price, bound(buyerSeed, 0, 4));
        assertEq(market.escrowed(), deposits);
        assertEq(usdc.balanceOf(address(market)), deposits);

        _fuzzFinish(roundId, entryId, probs, outcomeSeed, bound(endingSeed, 0, 2));

        assertEq(_fuzzClaimAll(entryId, orderSeed), deposits, "payouts equal deposits");
        assertEq(market.escrowed(), 0);
        assertEq(usdc.balanceOf(address(market)), 0);
    }

    function _fuzzBuy(uint256 entryId, uint256 price, uint256 count) internal returns (uint256) {
        for (uint256 i = 0; i < count; ++i) {
            address who = address(uint160(0xB0000 + i));
            fuzzBuyers.push(who);
            usdc.mint(who, price);
            vm.startPrank(who);
            usdc.approve(address(market), price);
            market.buyForecast(entryId);
            vm.stopPrank();
        }
        return count;
    }

    /// Ending 0: revealed. Ending 1: the reveal deadline passes. Ending 2: the round is voided.
    function _fuzzFinish(uint256 roundId, uint256 entryId, uint16[] memory probs, uint16 outcomeSeed, uint256 ending)
        internal
    {
        if (ending == 2) {
            vm.warp(uint256(end) + VOID_DELAY);
            market.voidRound(roundId);
            return;
        }
        int64[] memory endValues = _values(probs.length, P0);
        for (uint256 i = 0; i < probs.length; ++i) {
            if ((outcomeSeed >> i) & 1 == 1) endValues[i] = P0 + 1;
        }
        _settleWith(roundId, _values(probs.length, P0), endValues);
        if (ending == 0) _reveal(entryId, probs);
        else vm.warp(market.revealDeadline(roundId));
    }

    /// Claims for every buyer and the seller in an arbitrary order; slot `count` is the seller.
    function _fuzzClaimAll(uint256 entryId, uint256 orderSeed) internal returns (uint256 paid) {
        uint256 count = fuzzBuyers.length;
        bool[] memory done = new bool[](count + 1);
        for (uint256 step = 0; step <= count; ++step) {
            uint256 pick = uint256(keccak256(abi.encode(orderSeed, step))) % (count + 1);
            while (done[pick]) pick = (pick + 1) % (count + 1);
            done[pick] = true;

            uint256 before = usdc.balanceOf(address(market));
            if (pick == count) market.claimPayoutFor(entryId);
            else market.claimRefundFor(entryId, fuzzBuyers[pick]);
            paid += before - usdc.balanceOf(address(market));
        }
    }
}
