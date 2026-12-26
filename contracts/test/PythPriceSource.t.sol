// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PythPriceSource} from "../src/PythPriceSource.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";
import {IPriceSource} from "../src/interfaces/IPriceSource.sol";
import {IYouKnowMarketTypes} from "../src/interfaces/IYouKnowMarketTypes.sol";
import {MockPyth} from "./mocks/MockPyth.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";
import {PythUpdateFixture} from "./fixtures/PythUpdateFixture.sol";

/// @dev The Pyth price source: docs/specs/contract.md, section 8.
contract PythPriceSourceTest is Test, IYouKnowMarketTypes {
    MockPyth internal pyth;
    PythPriceSource internal source;

    bytes32 internal constant ETH = keccak256("ETH/USD");
    bytes32 internal constant SOL = keccak256("SOL/USD");
    uint64 internal constant MAX_DELAY = 60;
    uint64 internal constant T = 1_800_000_000;

    function setUp() public {
        vm.warp(T + 1 hours);
        pyth = new MockPyth();
        source = new PythPriceSource(address(pyth), MAX_DELAY);
    }

    function _feeds() internal pure returns (bytes32[] memory feeds) {
        feeds = new bytes32[](2);
        feeds[0] = ETH;
        feeds[1] = SOL;
    }

    function _update(bytes32 id, int64 price, uint64 publishTime, uint64 prevPublishTime)
        internal
        pure
        returns (MockPyth.Update memory)
    {
        return MockPyth.Update({
            id: id, price: price, expo: -8, publishTime: publishTime, prevPublishTime: prevPublishTime
        });
    }

    /// One packet with a price for each of the two feeds, published at `publishTime`.
    function _data(uint64 publishTime, uint64 prevPublishTime, int64 ethPrice, int64 solPrice)
        internal
        pure
        returns (bytes[] memory data)
    {
        MockPyth.Update[] memory updates = new MockPyth.Update[](2);
        updates[0] = _update(SOL, solPrice, publishTime, prevPublishTime);
        updates[1] = _update(ETH, ethPrice, publishTime, prevPublishTime);
        data = new bytes[](1);
        data[0] = abi.encode(updates);
    }

    function test_Constructor() public {
        assertEq(source.pyth(), address(pyth));
        assertEq(source.maxDelay(), MAX_DELAY);
        vm.expectRevert(PythPriceSource.ZeroPythAddress.selector);
        new PythPriceSource(address(0), MAX_DELAY);
    }

    function test_UpdateFee_ComesFromPyth() public {
        bytes[] memory data = _data(T, T - 1, 2_000e8, 100e8);
        assertEq(source.updateFee(data), 20);
        pyth.setFeePerPrice(7);
        assertEq(source.updateFee(data), 14);
    }

    /// Prices come back in the order of the requested feeds, whatever the order in the data.
    function test_PricesAt_ReturnsPricesInFeedOrder() public {
        bytes[] memory data = _data(T, T - 1, 2_000e8, 100e8);
        IPriceSource.Price[] memory prices = source.pricesAt{value: 20}(_feeds(), T, data);

        assertEq(prices.length, 2);
        assertEq(prices[0].price, 2_000e8);
        assertEq(prices[1].price, 100e8);
        assertEq(prices[0].expo, -8);
        assertEq(prices[0].publishTime, T);
        assertEq(address(pyth).balance, 20, "the fee reaches Pyth");
        assertEq(address(source).balance, 0);
    }

    /// The exponent of each feed is passed on as it is.
    function test_PricesAt_KeepsTheExponent() public {
        MockPyth.Update[] memory updates = new MockPyth.Update[](2);
        updates[0] = _update(ETH, 2_000e8, T, T - 1);
        updates[1] = _update(SOL, 100e5, T, T - 1);
        updates[1].expo = -5;
        bytes[] memory data = new bytes[](1);
        data[0] = abi.encode(updates);

        IPriceSource.Price[] memory prices = source.pricesAt{value: 20}(_feeds(), T, data);
        assertEq(prices[0].expo, -8);
        assertEq(prices[1].expo, -5);
    }

    /// Pyth keeps any excess, so the source takes exactly the fee.
    function test_PricesAt_RequiresTheExactFee() public {
        bytes[] memory data = _data(T, T - 1, 2_000e8, 100e8);
        vm.expectRevert(abi.encodeWithSelector(PythPriceSource.WrongFee.selector, 19, 20));
        source.pricesAt{value: 19}(_feeds(), T, data);
        vm.expectRevert(abi.encodeWithSelector(PythPriceSource.WrongFee.selector, 21, 20));
        source.pricesAt{value: 21}(_feeds(), T, data);
    }

    /// A price published up to `maxDelay` seconds after the requested one is accepted, and no later.
    function test_PricesAt_AcceptsPricesWithinTheDelay() public {
        bytes[] memory data = _data(T + MAX_DELAY, T - 1, 2_000e8, 100e8);
        IPriceSource.Price[] memory prices = source.pricesAt{value: 20}(_feeds(), T, data);
        assertEq(prices[0].publishTime, T + MAX_DELAY);

        data = _data(T + MAX_DELAY + 1, T - 1, 2_000e8, 100e8);
        vm.expectRevert(MockPyth.PriceFeedNotFoundWithinRange.selector);
        source.pricesAt{value: 20}(_feeds(), T, data);
    }

    /// Only the first price at or after the requested second is accepted: the caller cannot pick a later one.
    function test_PricesAt_RejectsAPriceThatIsNotTheFirst() public {
        // The previous price of the feed was published at the requested second, so this one is the second.
        bytes[] memory data = _data(T + 5, T, 2_000e8, 100e8);
        vm.expectRevert(MockPyth.PriceFeedNotFoundWithinRange.selector);
        source.pricesAt{value: 20}(_feeds(), T, data);

        // A price from before the requested second is rejected too.
        data = _data(T - 1, T - 2, 2_000e8, 100e8);
        vm.expectRevert(MockPyth.PriceFeedNotFoundWithinRange.selector);
        source.pricesAt{value: 20}(_feeds(), T, data);
    }

    function test_PricesAt_RejectsAMissingFeed() public {
        MockPyth.Update[] memory updates = new MockPyth.Update[](1);
        updates[0] = _update(ETH, 2_000e8, T, T - 1);
        bytes[] memory data = new bytes[](1);
        data[0] = abi.encode(updates);

        vm.expectRevert(MockPyth.PriceFeedNotFoundWithinRange.selector);
        source.pricesAt{value: 10}(_feeds(), T, data);
    }

    // ------------------------------------------------- With the market

    /// A whole round through the market and the price source: fee, outcomes, reveal and payouts.
    function test_Market_SettlesThroughTheSource() public {
        MockUSDC usdc = new MockUSDC();
        address organizer = makeAddr("organizer");
        address seller = makeAddr("seller");
        address buyer = makeAddr("buyer");
        address keeper = makeAddr("keeper");
        vm.deal(keeper, 1 ether);

        vm.prank(organizer);
        YouKnowMarket market = new YouKnowMarket(address(usdc), address(source), makeAddr("relayer"));

        uint64 start = uint64(block.timestamp) + 5 minutes;
        uint64 end = start + 55 minutes;
        vm.prank(organizer);
        uint256 roundId = market.openRound(start, 55 minutes, _feeds(), bytes32(0), 1 hours, 6 hours);

        uint16[] memory probs = new uint16[](2);
        probs[0] = 7_000;
        probs[1] = 4_000;
        bytes32 salt = keccak256("salt");
        usdc.mint(seller, 16_000_000);
        usdc.mint(buyer, 10_000_000);
        vm.startPrank(seller);
        usdc.approve(address(market), 16_000_000);
        uint256 entryId =
            market.commitForecast(roundId, market.commitHashOf(roundId, seller, probs, salt), 10_000_000, 16_000_000);
        vm.stopPrank();
        vm.startPrank(buyer);
        usdc.approve(address(market), 10_000_000);
        market.buyForecast(entryId);
        vm.stopPrank();

        // ETH ends higher, SOL lower: both sides of the forecast are right.
        bytes[] memory startData = _data(start, start - 1, 2_000e8, 100e8);
        bytes[] memory endData = _data(end + 2, end - 1, 2_100e8, 90e8);
        vm.warp(end + 30);

        uint256 keeperBefore = keeper.balance;
        vm.prank(keeper);
        market.settleRound{value: 1 ether}(roundId, startData, endData);
        assertEq(keeper.balance, keeperBefore - 40, "two packets of two prices, the excess is returned");
        assertEq(address(pyth).balance, 40);
        assertEq(market.getRound(roundId).outcomes, 1);

        market.revealForecast(entryId, probs, salt);
        // (0.676 + 0.424) / 2 = 0.55 of the price.
        assertEq(market.getEntry(entryId).score, 5_500_000_000);
        market.claimRefundFor(entryId, buyer);
        market.claimPayoutFor(entryId);
        assertEq(usdc.balanceOf(buyer), 4_500_000);
        assertEq(usdc.balanceOf(seller), 16_000_000 + 5_500_000);
        assertEq(market.escrowed(), 0);
    }

    /// Without a price in time the round cannot be settled; Pyth's own error passes through,
    /// and the round is voided after the void delay.
    function test_Market_CannotSettleWithoutAPriceInTime() public {
        address organizer = makeAddr("organizer");
        address relayer = makeAddr("relayer");
        address token = address(new MockUSDC());
        vm.prank(organizer);
        YouKnowMarket market = new YouKnowMarket(token, address(source), relayer);
        uint64 start = uint64(block.timestamp) + 5 minutes;
        uint64 end = start + 55 minutes;
        vm.prank(organizer);
        uint256 roundId = market.openRound(start, 55 minutes, _feeds(), bytes32(0), 1 hours, 6 hours);

        bytes[] memory startData = _data(start, start - 1, 2_000e8, 100e8);
        bytes[] memory lateEndData = _data(end + MAX_DELAY + 1, end - 1, 2_100e8, 90e8);
        vm.warp(end + 5 minutes);
        vm.expectRevert(MockPyth.PriceFeedNotFoundWithinRange.selector);
        market.settleRound{value: 40}(roundId, startData, lateEndData);

        vm.warp(uint256(end) + 6 hours);
        market.voidRound(roundId);
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Voided));
    }
}

/// @dev The price source and a whole round against the real Pyth and USDC contracts on a Base Sepolia
/// fork, with real signed prices. Skipped unless BASE_SEPOLIA_RPC is set.
contract PythPriceSourceForkTest is Test, IYouKnowMarketTypes {
    address internal constant BASE_SEPOLIA_PYTH = 0xA2aa501b19aff244D90cc15a4Cf739D2725B5729;
    address internal constant BASE_SEPOLIA_USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;
    uint64 internal constant START = PythUpdateFixture.START;
    uint64 internal constant END = PythUpdateFixture.END;

    PythPriceSource internal source;

    function setUp() public {
        string memory rpc = vm.envOr("BASE_SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        source = new PythPriceSource(BASE_SEPOLIA_PYTH, 60);
    }

    function _data(bytes memory update) internal pure returns (bytes[] memory data) {
        data = new bytes[](1);
        data[0] = update;
    }

    function _feeds(bytes32 first, bytes32 second) internal pure returns (bytes32[] memory feeds) {
        feeds = new bytes32[](2);
        feeds[0] = first;
        feeds[1] = second;
    }

    function test_Fork_ReadsRealPrices() public {
        bytes[] memory data = _data(PythUpdateFixture.UPDATE_AT_START);
        uint256 fee = source.updateFee(data);
        assertGt(fee, 0, "Pyth charges a fee on Base Sepolia");

        IPriceSource.Price[] memory prices =
            source.pricesAt{value: fee}(_feeds(PythUpdateFixture.ETH_USD, PythUpdateFixture.SOL_USD), START, data);
        assertEq(prices[0].price, PythUpdateFixture.ETH_AT_START);
        assertEq(prices[1].price, PythUpdateFixture.SOL_AT_START);
        assertEq(prices[0].expo, -8);
        assertEq(prices[0].publishTime, START);

        // The order follows the request.
        prices = source.pricesAt{value: fee}(_feeds(PythUpdateFixture.SOL_USD, PythUpdateFixture.ETH_USD), START, data);
        assertEq(prices[0].price, PythUpdateFixture.SOL_AT_START);
        assertEq(prices[1].price, PythUpdateFixture.ETH_AT_START);
    }

    /// The real contract accepts the price only for its own second: one second earlier it is not the
    /// first price, and one second later it is too old.
    function test_Fork_AcceptsOnlyTheFirstPrice() public {
        bytes[] memory data = _data(PythUpdateFixture.UPDATE_AT_START);
        uint256 fee = source.updateFee(data);
        bytes32[] memory feeds = _feeds(PythUpdateFixture.ETH_USD, PythUpdateFixture.SOL_USD);

        vm.expectRevert();
        source.pricesAt{value: fee}(feeds, START - 1, data);
        vm.expectRevert();
        source.pricesAt{value: fee}(feeds, START + 1, data);
    }

    function test_Fork_RequiresTheExactFee() public {
        bytes[] memory data = _data(PythUpdateFixture.UPDATE_AT_START);
        uint256 fee = source.updateFee(data);
        bytes32[] memory feeds = _feeds(PythUpdateFixture.ETH_USD, PythUpdateFixture.SOL_USD);
        vm.expectRevert(abi.encodeWithSelector(PythPriceSource.WrongFee.selector, fee + 1, fee));
        source.pricesAt{value: fee + 1}(feeds, START, data);
    }

    address internal organizer = makeAddr("organizer");
    address internal seller = makeAddr("seller");
    address internal buyer = makeAddr("buyer");
    address internal keeper = makeAddr("keeper");

    /// A whole round with the real USDC and real signed Pyth prices for its start and its end:
    /// commit, purchase, settlement, reveal and payouts.
    function test_Fork_WholeRoundWithRealPrices() public {
        IERC20 usdc = IERC20(BASE_SEPOLIA_USDC);
        deal(address(usdc), seller, 16_000_000);
        deal(address(usdc), buyer, 10_000_000);

        vm.prank(organizer);
        YouKnowMarket market = new YouKnowMarket(address(usdc), address(source), makeAddr("relayer"));

        // The fork is moved to five minutes before the moment the first price was published.
        vm.warp(START - 5 minutes);
        bytes32[] memory feeds = _feeds(PythUpdateFixture.ETH_USD, PythUpdateFixture.SOL_USD);
        vm.prank(organizer);
        uint256 roundId = market.openRound(START, END - START, feeds, bytes32(0), 10 minutes, 1 hours);

        // The seller expects both assets to end lower: 30% and 40% for "higher".
        uint16[] memory probs = new uint16[](2);
        probs[0] = 3_000;
        probs[1] = 4_000;
        bytes32 hash = market.commitHashOf(roundId, seller, probs, keccak256("salt"));
        vm.startPrank(seller);
        usdc.approve(address(market), 16_000_000);
        uint256 entryId = market.commitForecast(roundId, hash, 10_000_000, 16_000_000);
        vm.stopPrank();
        vm.startPrank(buyer);
        usdc.approve(address(market), 10_000_000);
        market.buyForecast(entryId);
        vm.stopPrank();

        _settleWithRealPrices(market, roundId);
        assertEq(market.getRound(roundId).outcomes, 0, "both assets ended lower");

        market.revealForecast(entryId, probs, keccak256("salt"));
        // 70% and 60% on the right side: (0.676 + 0.424) / 2 = 0.55 of the price.
        assertEq(market.getEntry(entryId).score, 5_500_000_000);

        market.claimRefundFor(entryId, buyer);
        market.claimPayoutFor(entryId);
        assertEq(usdc.balanceOf(buyer), 4_500_000);
        assertEq(usdc.balanceOf(seller), 16_000_000 + 5_500_000);
        assertEq(market.escrowed(), 0);
        assertEq(usdc.balanceOf(address(market)), 0);
    }

    function _settleWithRealPrices(YouKnowMarket market, uint256 roundId) internal {
        vm.warp(END + 30);
        vm.deal(keeper, 1 ether);
        bytes[] memory startData = _data(PythUpdateFixture.UPDATE_AT_START);
        bytes[] memory endData = _data(PythUpdateFixture.UPDATE_AT_END);
        uint256 fee = source.updateFee(startData) + source.updateFee(endData);

        int64[] memory startPrices = new int64[](2);
        startPrices[0] = PythUpdateFixture.ETH_AT_START;
        startPrices[1] = PythUpdateFixture.SOL_AT_START;
        int64[] memory endPrices = new int64[](2);
        endPrices[0] = PythUpdateFixture.ETH_AT_END;
        endPrices[1] = PythUpdateFixture.SOL_AT_END;

        vm.expectEmit(address(market));
        emit RoundSettled(roundId, 0, END + 30, END + 30 + 10 minutes, startPrices, endPrices);
        vm.prank(keeper);
        market.settleRound{value: fee + 1 gwei}(roundId, startData, endData);
        assertEq(keeper.balance, 1 ether - fee, "the excess is returned");
    }

    /// Price data for the wrong moment does not settle a round: the end data cannot stand in for the start.
    function test_Fork_RejectsDataForAnotherMoment() public {
        vm.prank(organizer);
        YouKnowMarket market = new YouKnowMarket(BASE_SEPOLIA_USDC, address(source), makeAddr("relayer"));
        vm.warp(START - 5 minutes);
        vm.prank(organizer);
        uint256 roundId = market.openRound(
            START,
            END - START,
            _feeds(PythUpdateFixture.ETH_USD, PythUpdateFixture.SOL_USD),
            bytes32(0),
            10 minutes,
            1 hours
        );
        vm.warp(END + 30);

        bytes[] memory endData = _data(PythUpdateFixture.UPDATE_AT_END);
        uint256 fee = source.updateFee(endData) * 2;
        vm.expectRevert();
        market.settleRound{value: fee}(roundId, endData, endData);
        assertEq(uint8(market.getRound(roundId).status), uint8(RoundStatus.Open));
    }
}
