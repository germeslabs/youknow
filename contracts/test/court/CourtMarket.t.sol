// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CourtCases} from "../../src/court/CourtCases.sol";
import {CourtMarket} from "../../src/court/CourtMarket.sol";
import {ICourtEvidence, IKlerosCourt} from "../../src/court/IKlerosCourt.sol";
import {MockKlerosCourt} from "../mocks/MockKlerosCourt.sol";
import {MockUSDC} from "../mocks/MockUSDC.sol";

/// @dev Buyer or seller contract that calls back into the market when it receives native coin.
contract CallbackReceiver {
    CourtMarket private immutable market;
    bool public rejects;
    bytes public callback;
    bool public callbackSucceeded;
    bytes public callbackError;

    constructor(CourtMarket market_) {
        market = market_;
        market_.usdc().approve(address(market_), type(uint256).max);
    }

    function setRejects(bool value) external {
        rejects = value;
    }

    function setCallback(bytes calldata data) external {
        callback = data;
    }

    function run(bytes calldata data) external payable {
        (bool ok, bytes memory result) = address(market).call{value: msg.value}(data);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
    }

    receive() external payable {
        require(!rejects, "no native");
        if (callback.length != 0) (callbackSucceeded, callbackError) = address(market).call(callback);
    }
}

abstract contract CourtMarketBase is Test {
    string internal constant QUESTION = "/ipfs/question";
    string internal constant SELLER_EVIDENCE = "/ipfs/seller";
    string internal constant BUYER_EVIDENCE = "/ipfs/buyer";
    bytes32 internal constant SALT = keccak256("salt");
    uint256 internal constant MAX_PRICE = 2e6;
    uint64 internal constant WINDOW = 15 minutes;
    uint64 internal constant TIMEOUT = 3 days;
    uint128 internal constant P = 1e6;

    MockUSDC internal usdc;
    MockKlerosCourt internal court;
    CourtMarket internal market;
    address internal seller = makeAddr("seller");
    address internal buyer = makeAddr("buyer");
    uint64 internal salesClose;
    uint64 internal answerTime;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        usdc = new MockUSDC();
        court = new MockKlerosCourt();
        // A foreign dispute first, so that dispute ids and deal ids differ.
        court.createDispute{value: 0.06 ether}(2, abi.encode(21, 3));
        court.createDispute{value: 0.06 ether}(2, abi.encode(21, 3));
        market = new CourtMarket(address(usdc), address(court), 21, 3, MAX_PRICE, WINDOW, WINDOW, TIMEOUT);
        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        _fund(seller);
        _fund(buyer);
    }

    function _fund(address who) internal {
        usdc.mint(who, 100e6);
        vm.deal(who, 10 ether);
        vm.prank(who);
        usdc.approve(address(market), type(uint256).max);
    }

    function _offer(uint256 price, uint16 probability) internal returns (uint256 id) {
        bytes32 hash = market.commitHashOf(seller, probability, SALT);
        uint256 fee = market.courtFee();
        vm.prank(seller);
        id = market.offer{value: fee}(buyer, QUESTION, hash, price, salesClose, answerTime);
    }

    function _sold(uint256 price, uint16 probability) internal returns (uint256 id) {
        id = _offer(price, probability);
        vm.prank(buyer);
        market.buy(id);
    }

    function _answered(uint256 price, uint16 probability, bool yes) internal returns (uint256 id) {
        id = _sold(price, probability);
        vm.warp(answerTime);
        vm.prank(seller);
        market.answer(id, probability, SALT, yes, SELLER_EVIDENCE);
    }

    function _disputed(uint256 price, uint16 probability, bool yes) internal returns (uint256 id) {
        id = _answered(price, probability, yes);
        uint256 fee = market.courtFee();
        vm.prank(buyer);
        market.dispute{value: fee}(id, BUYER_EVIDENCE);
    }

    function _rule(uint256 id, uint256 ruling) internal {
        court.giveRuling(market.getCase(id).disputeId, ruling);
    }

    function _assertPayouts(
        uint256 id,
        uint256 sellerUsdc,
        uint256 buyerUsdc,
        uint256 sellerNative,
        uint256 buyerNative
    ) internal view {
        (bool ready, uint256 su, uint256 bu, uint256 sn, uint256 bn) = market.payouts(id);
        assertTrue(ready, "ready");
        assertEq(su, sellerUsdc, "seller USDC");
        assertEq(bu, buyerUsdc, "buyer USDC");
        assertEq(sn, sellerNative, "seller native");
        assertEq(bn, buyerNative, "buyer native");
    }

    function _assertNotReady(uint256 id) internal view {
        (bool ready, uint256 a, uint256 b, uint256 c, uint256 d) = market.payouts(id);
        assertFalse(ready);
        assertEq(a + b + c + d, 0);
    }

    /// The four claims, numbered by the columns of the table in section 5 of the specification.
    function _claim(uint256 id, uint256 which) internal {
        if (which == 0) market.claimSellerUsdc(id);
        else if (which == 1) market.claimBuyerUsdc(id);
        else if (which == 2) market.claimSellerNative(id);
        else market.claimBuyerNative(id);
    }

    /// One of the 24 orders of the four claims for each seed from 0 to 23.
    function _order(uint256 seed) internal pure returns (uint256[4] memory order) {
        order = [uint256(0), 1, 2, 3];
        for (uint256 i = 4; i > 1; --i) {
            uint256 j = seed % i;
            seed /= i;
            (order[i - 1], order[j]) = (order[j], order[i - 1]);
        }
    }

    function _claimAll(uint256 id, uint256 su, uint256 bu, uint256 sn, uint256 bn) internal {
        _claimAll(id, 0, su, bu, sn, bn);
    }

    /// Makes the four claims in the order given by the seed. Checks that a zero amount cannot be claimed,
    /// what each wallet received, that the market ends with nothing and that no claim works twice.
    function _claimAll(uint256 id, uint256 seed, uint256 su, uint256 bu, uint256 sn, uint256 bn) internal {
        _assertPayouts(id, su, bu, sn, bn);
        uint256[4] memory amounts = [su, bu, sn, bn];
        uint256[4] memory before = [usdc.balanceOf(seller), usdc.balanceOf(buyer), seller.balance, buyer.balance];
        uint256[4] memory order = _order(seed);
        for (uint256 i; i < 4; ++i) {
            if (amounts[order[i]] == 0) vm.expectRevert(CourtMarket.NothingToClaim.selector);
            _claim(id, order[i]);
        }
        assertEq(usdc.balanceOf(seller) - before[0], su, "seller received USDC");
        assertEq(usdc.balanceOf(buyer) - before[1], bu, "buyer received USDC");
        assertEq(seller.balance - before[2], sn, "seller received native");
        assertEq(buyer.balance - before[3], bn, "buyer received native");
        assertEq(usdc.balanceOf(address(market)), 0, "market USDC");
        assertEq(address(market).balance, 0, "market native");
        _assertPayouts(id, su, bu, sn, bn);

        for (uint256 i; i < 4; ++i) {
            bool paid = amounts[i] != 0;
            vm.expectRevert(paid ? CourtMarket.AlreadyClaimed.selector : CourtMarket.NothingToClaim.selector);
            _claim(id, i);
        }
        _assertClaimed(id, su != 0, bu != 0, sn != 0, bn != 0);
    }

    function _assertClaimed(uint256 id, bool sellerUsdc, bool buyerUsdc, bool sellerNative, bool buyerNative)
        internal
        view
    {
        CourtMarket.Deal memory d = market.getDeal(id);
        assertEq(d.sellerUsdcClaimed, sellerUsdc, "seller USDC claimed");
        assertEq(d.buyerUsdcClaimed, buyerUsdc, "buyer USDC claimed");
        assertEq(d.sellerNativeClaimed, sellerNative, "seller native claimed");
        assertEq(d.buyerNativeClaimed, buyerNative, "buyer native claimed");
    }

    /// A deal where the court gave the other answer and the buyer paid a fee of 0.03, below the reserve.
    function _overturnedWithLowerFee() internal returns (uint256 id) {
        id = _answered(P, 8000, true);
        court.setFeePerJuror(0.01 ether);
        vm.prank(buyer);
        market.dispute{value: 0.03 ether}(id, BUYER_EVIDENCE);
        _rule(id, 2);
    }
}

contract CourtMarketTest is CourtMarketBase {
    // -------------------------------------------------------- Constructor

    function _deploy(address u, address c, uint256 jurors, uint256 maxPrice, uint64 a, uint64 b, uint64 t) internal {
        new CourtMarket(u, c, 21, jurors, maxPrice, a, b, t);
    }

    function test_Constructor_StoresValues() public view {
        assertEq(address(market.usdc()), address(usdc));
        assertEq(address(market.court()), address(court));
        assertEq(market.courtExtraData(), abi.encode(21, 3));
        assertEq(market.maxPrice(), MAX_PRICE);
        assertEq(market.revealWindow(), WINDOW);
        assertEq(market.disputeWindow(), WINDOW);
        assertEq(market.courtTimeout(), TIMEOUT);
    }

    function test_Constructor_RejectsBadArguments() public {
        address u = address(usdc);
        address c = address(court);
        vm.expectRevert(CourtMarket.ZeroAddress.selector);
        _deploy(address(0), c, 3, 5, 1, 1, 1);
        vm.expectRevert(CourtCases.ZeroCourt.selector);
        _deploy(u, address(0), 3, 5, 1, 1, 1);
        vm.expectRevert(CourtCases.BadJurorCount.selector);
        _deploy(u, c, 2, 5, 1, 1, 1);
        vm.expectRevert(CourtMarket.BadPrice.selector);
        _deploy(u, c, 3, 0, 1, 1, 1);
        vm.expectRevert(CourtMarket.BadPrice.selector);
        _deploy(u, c, 3, 6, 1, 1, 1);
        uint256 tooBig = (uint256(type(uint128).max) / 5 + 1) * 5;
        vm.expectRevert(CourtMarket.BadPrice.selector);
        _deploy(u, c, 3, tooBig, 1, 1, 1);
        vm.expectRevert(CourtMarket.BadDuration.selector);
        _deploy(u, c, 3, 5, 0, 1, 1);
        vm.expectRevert(CourtMarket.BadDuration.selector);
        _deploy(u, c, 3, 5, 1, 0, 1);
        vm.expectRevert(CourtMarket.BadDuration.selector);
        _deploy(u, c, 3, 5, 1, 1, 0);
    }

    // --------------------------------------------------------------- Hash

    function test_CommitHash_MatchesSpecificationVector() public {
        vm.chainId(100);
        address at = 0x2222222222222222222222222222222222222222;
        deployCodeTo(
            "CourtMarket.sol:CourtMarket",
            abi.encode(address(usdc), address(court), 21, 3, MAX_PRICE, WINDOW, WINDOW, TIMEOUT),
            at
        );
        assertEq(
            CourtMarket(at)
                .commitHashOf(
                    0x1111111111111111111111111111111111111111,
                    6200,
                    0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f
                ),
            0x474b378b3918fd1be14f35b7498ad2f7fd9f199903d802a3d00bc5a83ca8ab66
        );
    }

    // -------------------------------------------------------------- Offer

    function test_Offer_TakesDepositsAndStoresTheDeal() public {
        bytes32 hash = market.commitHashOf(seller, 8000, SALT);
        uint256 fee = market.courtFee();
        vm.expectEmit(address(market));
        emit CourtMarket.Offered(1, seller, buyer, QUESTION, hash, P, fee, salesClose, answerTime);
        assertEq(_offer(P, 8000), 1);
        assertEq(market.dealCount(), 1);
        assertEq(usdc.balanceOf(address(market)), 1.6e6);
        assertEq(address(market).balance, fee);

        CourtMarket.Deal memory d = market.getDeal(1);
        assertEq(d.seller, seller);
        assertEq(d.buyer, buyer);
        assertEq(uint8(d.status), uint8(CourtMarket.DealStatus.Offered));
        assertEq(d.salesClose, salesClose);
        assertEq(d.answerTime, answerTime);
        assertEq(d.price, P);
        assertEq(d.courtReserve, fee);
        assertEq(d.commitHash, hash);
        assertEq(d.questionURI, QUESTION);
        _assertClaimed(1, false, false, false, false);
        _assertNotReady(1);
    }

    function _badOffer(bytes memory err, string memory uri, bytes32 hash, uint256 price, uint64 close, uint64 at)
        internal
    {
        uint256 fee = market.courtFee();
        vm.expectRevert(err);
        vm.prank(seller);
        market.offer{value: fee}(buyer, uri, hash, price, close, at);
    }

    function test_Offer_RejectsBadArguments() public {
        bytes32 h = SALT;
        uint64 now_ = uint64(block.timestamp);
        _badOffer(abi.encodePacked(CourtMarket.EmptyQuestion.selector), "", h, P, salesClose, answerTime);
        _badOffer(abi.encodePacked(CourtMarket.ZeroHash.selector), QUESTION, 0, P, salesClose, answerTime);
        bytes memory price = abi.encodePacked(CourtMarket.BadPrice.selector);
        _badOffer(price, QUESTION, h, 0, salesClose, answerTime);
        _badOffer(price, QUESTION, h, P + 1, salesClose, answerTime);
        _badOffer(price, QUESTION, h, MAX_PRICE + 5, salesClose, answerTime);
        bytes memory schedule = abi.encodePacked(CourtMarket.BadSchedule.selector);
        _badOffer(schedule, QUESTION, h, P, now_, answerTime);
        _badOffer(schedule, QUESTION, h, P, salesClose, salesClose - 1);
        _badOffer(schedule, QUESTION, h, P, salesClose, now_ + 30 days + 1);
        _badOffer(schedule, QUESTION, h, P, salesClose, type(uint64).max);
    }

    function test_Offer_RejectsTheZeroAddressAndTheSellerAsBuyer() public {
        bytes32 hash = market.commitHashOf(seller, 8000, SALT);
        uint256 fee = market.courtFee();
        vm.startPrank(seller);
        vm.expectRevert(CourtMarket.BadBuyer.selector);
        market.offer{value: fee}(address(0), QUESTION, hash, P, salesClose, answerTime);
        vm.expectRevert(CourtMarket.BadBuyer.selector);
        market.offer{value: fee}(seller, QUESTION, hash, P, salesClose, answerTime);
        vm.stopPrank();
        assertEq(market.dealCount(), 0);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
    }

    function test_Offer_AcceptsLimits() public {
        salesClose = uint64(block.timestamp + 1);
        answerTime = salesClose;
        _offer(MAX_PRICE, 0);
        answerTime = uint64(block.timestamp + 30 days);
        _offer(5, 10_000);
        assertEq(usdc.balanceOf(address(market)), 3.2e6 + 8);
    }

    function test_Offer_RequiresTheExactLiveReserve() public {
        uint256 fee = market.courtFee();
        vm.startPrank(seller);
        vm.expectRevert(abi.encodeWithSelector(CourtMarket.WrongReserve.selector, fee - 1, fee));
        market.offer{value: fee - 1}(buyer, QUESTION, SALT, P, salesClose, answerTime);
        vm.expectRevert(abi.encodeWithSelector(CourtMarket.WrongReserve.selector, fee + 1, fee));
        market.offer{value: fee + 1}(buyer, QUESTION, SALT, P, salesClose, answerTime);
    }

    // ------------------------------------------------------ Cancel and buy

    function test_Cancel_ReturnsDeposits_BeforeAndAfterSalesClose() public {
        uint256 fee = market.courtFee();
        uint256 id = _offer(P, 8000);
        vm.expectEmit(address(market));
        emit CourtMarket.Cancelled(id);
        vm.prank(seller);
        market.cancel(id);
        _claimAll(id, 1.6e6, 0, fee, 0);

        id = _offer(P, 8000);
        vm.warp(answerTime + 10 days);
        _assertNotReady(id);
        vm.prank(seller);
        market.cancel(id);
        _claimAll(id, 1.6e6, 0, fee, 0);
    }

    function test_Cancel_Rejections() public {
        vm.prank(seller);
        vm.expectRevert(CourtMarket.UnknownDeal.selector);
        market.cancel(1);
        uint256 id = _offer(P, 8000);
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.NotSeller.selector);
        market.cancel(id);
        vm.prank(buyer);
        market.buy(id);
        vm.prank(seller);
        vm.expectRevert(CourtMarket.NotForSale.selector);
        market.cancel(id);
        id = _offer(P, 8000);
        vm.startPrank(seller);
        market.cancel(id);
        vm.expectRevert(CourtMarket.NotForSale.selector);
        market.cancel(id);
    }

    function test_Buy_TakesThePriceUntilSalesClose() public {
        uint256 id = _offer(P, 8000);
        uint256 late = _offer(P, 8000);
        vm.warp(salesClose - 1);
        vm.expectEmit(address(market));
        emit CourtMarket.Bought(id, buyer);
        vm.prank(buyer);
        market.buy(id);
        assertEq(usdc.balanceOf(address(market)), 2 * 1.6e6 + P);
        assertEq(market.getDeal(id).buyer, buyer);
        vm.warp(salesClose);
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.SalesClosed.selector);
        market.buy(late);
        // The order of the checks: the status, then the time, then the caller.
        vm.expectRevert(CourtMarket.SalesClosed.selector);
        market.buy(late);
        vm.prank(seller);
        market.cancel(late);
        vm.expectRevert(CourtMarket.NotForSale.selector);
        market.buy(late);
    }

    function test_Buy_Rejections() public {
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.UnknownDeal.selector);
        market.buy(1);
        uint256 id = _offer(P, 8000);
        address other = makeAddr("other");
        _fund(other);
        vm.prank(other);
        vm.expectRevert(CourtMarket.NotBuyer.selector);
        market.buy(id);
        vm.prank(seller);
        vm.expectRevert(CourtMarket.NotBuyer.selector);
        market.buy(id);
        assertEq(uint8(market.getDeal(id).status), uint8(CourtMarket.DealStatus.Offered));
        assertEq(usdc.balanceOf(other), 100e6);
        vm.prank(buyer);
        market.buy(id);
        assertEq(market.getDeal(id).buyer, buyer);
        vm.prank(other);
        vm.expectRevert(CourtMarket.NotForSale.selector);
        market.buy(id);
        id = _offer(P, 8000);
        vm.prank(seller);
        market.cancel(id);
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.NotForSale.selector);
        market.buy(id);
    }

    // ------------------------------------------------------------- Answer

    function test_Answer_WindowLimits() public {
        uint256 early = _sold(P, 8000);
        uint256 late = _sold(P, 8000);
        vm.startPrank(seller);
        vm.warp(answerTime - 1);
        vm.expectRevert(CourtMarket.TooEarly.selector);
        market.answer(early, 8000, SALT, true, "");
        vm.warp(answerTime);
        vm.expectEmit(address(market));
        emit CourtMarket.Answered(early, 8000, SALT, true, SELLER_EVIDENCE);
        market.answer(early, 8000, SALT, true, SELLER_EVIDENCE);

        vm.warp(answerTime + WINDOW - 1);
        _assertNotReady(late);
        uint256 snapshot = vm.snapshotState();
        market.answer(late, 8000, SALT, true, "");
        vm.revertToState(snapshot);
        vm.warp(answerTime + WINDOW);
        vm.expectRevert(CourtMarket.WindowClosed.selector);
        market.answer(late, 8000, SALT, true, "");
        vm.stopPrank();
        _assertPayouts(late, 0, 2.6e6, market.courtFee(), 0);
    }

    function test_Answer_Rejections() public {
        vm.prank(seller);
        vm.expectRevert(CourtMarket.UnknownDeal.selector);
        market.answer(1, 8000, SALT, true, "");
        uint256 unsold = _offer(P, 8000);
        uint256 id = _sold(P, 8000);
        uint256 impossible = _sold(P, 10_001);
        vm.warp(answerTime);
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.NotSeller.selector);
        market.answer(id, 8000, SALT, true, "");
        vm.startPrank(seller);
        vm.expectRevert(CourtMarket.NotSold.selector);
        market.answer(unsold, 8000, SALT, true, "");
        vm.expectRevert(CourtMarket.HashMismatch.selector);
        market.answer(id, 7999, SALT, true, "");
        vm.expectRevert(CourtMarket.HashMismatch.selector);
        market.answer(id, 8000, keccak256("other"), true, "");
        vm.expectRevert(CourtMarket.BadProbability.selector);
        market.answer(impossible, 10_001, SALT, true, "");
        market.answer(id, 8000, SALT, true, "");
        vm.expectRevert(CourtMarket.NotSold.selector);
        market.answer(id, 8000, SALT, false, "");
    }

    // ------------------------------------------------------------ Dispute

    function test_Dispute_WindowLimits() public {
        uint256 id = _answered(P, 8000, true);
        uint256 fee = market.courtFee();
        vm.warp(answerTime + WINDOW - 1);
        _assertNotReady(id);
        uint256 snapshot = vm.snapshotState();
        vm.prank(buyer);
        market.dispute{value: fee}(id, "");
        _assertNotReady(id);
        vm.revertToState(snapshot);
        vm.warp(answerTime + WINDOW);
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.WindowClosed.selector);
        market.dispute{value: fee}(id, "");
        _claimAll(id, 2.456e6, 0.144e6, fee, 0);
    }

    function test_Dispute_Rejections() public {
        uint256 fee = market.courtFee();
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.UnknownDeal.selector);
        market.dispute{value: fee}(1, "");
        uint256 id = _sold(P, 8000);
        vm.prank(buyer);
        vm.expectRevert(CourtMarket.NotAnswered.selector);
        market.dispute{value: fee}(id, "");
        vm.warp(answerTime);
        vm.prank(seller);
        market.answer(id, 8000, SALT, true, "");
        vm.prank(seller);
        vm.expectRevert(CourtMarket.NotBuyer.selector);
        market.dispute{value: fee}(id, "");
        vm.startPrank(buyer);
        vm.expectRevert(abi.encodeWithSelector(CourtCases.WrongCourtFee.selector, fee - 1, fee));
        market.dispute{value: fee - 1}(id, "");
        vm.expectRevert(abi.encodeWithSelector(CourtCases.WrongCourtFee.selector, fee + 1, fee));
        market.dispute{value: fee + 1}(id, "");
        market.dispute{value: fee}(id, "");
        vm.expectRevert(CourtMarket.NotAnswered.selector);
        market.dispute{value: fee}(id, "");
    }

    function test_Dispute_PublishesTheCaseAndEachSidesEvidence() public {
        uint256 id = _answered(P, 8000, true);
        uint256 fee = market.courtFee();
        vm.expectEmit(address(market));
        emit ICourtEvidence.MetaEvidence(id, QUESTION);
        vm.expectEmit(address(market));
        emit ICourtEvidence.Dispute(court, 2, id, id);
        vm.expectEmit(address(market));
        emit ICourtEvidence.Evidence(court, id, seller, SELLER_EVIDENCE);
        vm.expectEmit(address(market));
        emit ICourtEvidence.Evidence(court, id, buyer, BUYER_EVIDENCE);
        vm.expectEmit(address(market));
        emit CourtMarket.Disputed(id, 2, fee);
        vm.prank(buyer);
        market.dispute{value: fee}(id, BUYER_EVIDENCE);
        assertEq(address(court).balance, 0.12 ether + fee);
        assertEq(market.getDeal(id).courtFeePaid, fee);
        assertEq(market.getDeal(id).disputedAt, block.timestamp);
    }

    // ------------------------------------------------- Payouts, section 5

    function test_Payout_NoAnswerInTime() public {
        uint256 id = _sold(P, 8000);
        vm.warp(answerTime + WINDOW);
        _claimAll(id, 0, 2.6e6, market.courtFee(), 0);
    }

    function test_Payout_UndisputedWrongForecast() public {
        uint256 id = _answered(P, 8000, false);
        vm.warp(block.timestamp + WINDOW);
        _claimAll(id, 0.096e6, 2.504e6, market.courtFee(), 0);
    }

    function test_Payout_CourtConfirms() public {
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 1);
        _claimAll(id, 2.456e6, 0.144e6, market.courtFee(), 0);
        id = _disputedAgain(false);
        _rule(id, 2);
        _claimAll(id, 0.096e6, 2.504e6, market.courtFee(), 0);
    }

    function test_Payout_CourtOverturns() public {
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 2);
        _claimAll(id, 0, 2.6e6, 0, market.courtFee());
        id = _disputedAgain(false);
        _rule(id, 1);
        _claimAll(id, 0, 2.6e6, 0, market.courtFee());
    }

    function test_Payout_CourtRefuses() public {
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 0);
        _claimAll(id, 1.6e6, 1e6, market.courtFee(), 0);
    }

    function _disputedAgain(bool yes) internal returns (uint256) {
        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        return _disputed(P, 8000, yes);
    }

    function test_Payout_FeeRisesOrFallsBeforeTheDispute() public {
        uint256 reserve = market.courtFee();
        uint256 id = _answered(P, 8000, true);
        uint256 snapshot = vm.snapshotState();

        court.setFeePerJuror(0.05 ether);
        vm.prank(buyer);
        market.dispute{value: 0.15 ether}(id, "");
        _rule(id, 2);
        _claimAll(id, 0, 2.6e6, 0, reserve);

        vm.revertToState(snapshot);
        court.setFeePerJuror(0.01 ether);
        vm.prank(buyer);
        market.dispute{value: 0.03 ether}(id, "");
        _rule(id, 2);
        _claimAll(id, 0, 2.6e6, reserve - 0.03 ether, 0.03 ether);
    }

    function _settleUndisputed(uint128 price, uint16 probability, bool yes, uint256 sellerUsdc) internal {
        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        uint256 id = _answered(price, probability, yes);
        assertEq(market.getDeal(id).probability, probability);
        vm.warp(block.timestamp + WINDOW);
        _claimAll(id, sellerUsdc, uint256(price) * 26 / 10 - sellerUsdc, market.courtFee(), 0);
    }

    /// Amounts are 1.6 of the price plus the score of the specification times the price.
    function test_Payout_ExactAmountsForOtherForecasts() public {
        _settleUndisputed(P, 6200, true, 1.6e6 + 480_160);
        _settleUndisputed(P, 6200, false, 1.6e6 - 583_840);
        _settleUndisputed(P, 5000, true, 1.6e6);
        _settleUndisputed(P, 5000, false, 1.6e6);
        // Clipped to 20% and 80%.
        _settleUndisputed(P, 0, true, 1.6e6 - 1_504_000);
        _settleUndisputed(P, 0, false, 1.6e6 + 856_000);
        _settleUndisputed(P, 10_000, true, 1.6e6 + 856_000);
        _settleUndisputed(P, 10_000, false, 1.6e6 - 1_504_000);
        // The share is rounded down: 4.28 to 4 and -7.52 to -8.
        _settleUndisputed(5, 8000, true, 8 + 4);
        _settleUndisputed(5, 8000, false, 8 - 8);
    }

    /// The windows run from the answer and from the dispute, not from earlier moments.
    function test_Windows_StartAtTheActualAnswerAndDispute() public {
        uint256 id = _sold(P, 8000);
        vm.warp(answerTime + 7 minutes);
        vm.prank(seller);
        market.answer(id, 8000, SALT, true, "");
        uint256 answeredAt = block.timestamp;
        vm.warp(answeredAt + WINDOW - 1);
        _assertNotReady(id);
        uint256 fee = market.courtFee();
        vm.prank(buyer);
        market.dispute{value: fee}(id, "");
        uint256 disputedAt = block.timestamp;
        vm.warp(disputedAt + TIMEOUT - 1);
        _assertNotReady(id);
        uint256 snapshot = vm.snapshotState();
        _rule(id, 2);
        _assertPayouts(id, 0, 2.6e6, 0, fee);
        vm.revertToState(snapshot);
        vm.warp(disputedAt + TIMEOUT);
        _assertPayouts(id, 1.6e6, 1e6, fee, 0);
    }

    // ------------------------------------------------------------ Timeout

    function test_Timeout_RulingOneSecondBeforeCounts() public {
        uint256 id = _disputed(P, 8000, true);
        vm.warp(block.timestamp + TIMEOUT - 1);
        _assertNotReady(id);
        _rule(id, 2);
        vm.warp(block.timestamp + 10 days);
        _claimAll(id, 0, 2.6e6, 0, market.courtFee());
    }

    function test_Timeout_LateRulingChangesNothing() public {
        uint256 fee = market.courtFee();
        uint256 id = _disputed(P, 8000, true);
        vm.warp(block.timestamp + TIMEOUT);
        _assertPayouts(id, 1.6e6, 1e6, fee, 0);
        uint256 snapshot = vm.snapshotState();
        _rule(id, 2);
        assertEq(market.getCase(id).ruledAt, block.timestamp);
        _claimAll(id, 1.6e6, 1e6, fee, 0);

        vm.revertToState(snapshot);
        market.claimSellerUsdc(id);
        _rule(id, 2);
        _assertPayouts(id, 1.6e6, 1e6, fee, 0);
        market.claimSellerNative(id);
        market.claimBuyerUsdc(id);
        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimBuyerNative(id);
        assertEq(usdc.balanceOf(seller), 100e6);
        assertEq(usdc.balanceOf(buyer), 100e6);
        assertEq(seller.balance, 10 ether);
        assertEq(buyer.balance, 10 ether - fee);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
    }

    // ------------------------------------------------------------- Claims

    function test_Claim_Rejections() public {
        for (uint256 which; which < 4; ++which) {
            vm.expectRevert(CourtMarket.UnknownDeal.selector);
            _claim(1, which);
            vm.expectRevert(CourtMarket.UnknownDeal.selector);
            _claim(0, which);
        }
        _assertNotReady(1);
        uint256 id = _disputed(P, 8000, true);
        for (uint256 which; which < 4; ++which) {
            vm.expectRevert(CourtMarket.NotFinal.selector);
            _claim(id, which);
        }
        _rule(id, 0);
        vm.expectEmit(address(market));
        emit CourtMarket.SellerUsdcPaid(id, seller, 1.6e6);
        market.claimSellerUsdc(id);
        vm.expectEmit(address(market));
        emit CourtMarket.SellerNativePaid(id, seller, market.courtFee());
        market.claimSellerNative(id);
        vm.expectEmit(address(market));
        emit CourtMarket.BuyerUsdcPaid(id, buyer, 1e6);
        market.claimBuyerUsdc(id);
        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimBuyerNative(id);
        vm.expectRevert(CourtMarket.AlreadyClaimed.selector);
        market.claimSellerUsdc(id);
        vm.expectRevert(CourtMarket.AlreadyClaimed.selector);
        market.claimSellerNative(id);
        vm.expectRevert(CourtMarket.AlreadyClaimed.selector);
        market.claimBuyerUsdc(id);
    }

    /// Each claim has its own flag: a second claim of a coin is rejected while the others are still open.
    function test_Claim_EachCoinIsPaidOnce() public {
        uint256 reserve = market.courtFee();
        uint256 id = _overturnedWithLowerFee();

        vm.expectEmit(address(market));
        emit CourtMarket.BuyerNativePaid(id, buyer, 0.03 ether);
        market.claimBuyerNative(id);
        _assertClaimed(id, false, false, false, true);
        vm.expectRevert(CourtMarket.AlreadyClaimed.selector);
        market.claimBuyerNative(id);

        vm.expectEmit(address(market));
        emit CourtMarket.SellerNativePaid(id, seller, reserve - 0.03 ether);
        market.claimSellerNative(id);
        _assertClaimed(id, false, false, true, true);
        vm.expectRevert(CourtMarket.AlreadyClaimed.selector);
        market.claimSellerNative(id);

        vm.expectEmit(address(market));
        emit CourtMarket.BuyerUsdcPaid(id, buyer, 2.6e6);
        market.claimBuyerUsdc(id);
        _assertClaimed(id, false, true, true, true);
        vm.expectRevert(CourtMarket.AlreadyClaimed.selector);
        market.claimBuyerUsdc(id);

        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimSellerUsdc(id);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
    }

    function test_Claim_ZeroAmountReverts() public {
        // The court gave the other answer and the fee equals the reserve: nothing for the seller.
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 2);
        _assertPayouts(id, 0, 2.6e6, 0, market.courtFee());
        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimSellerUsdc(id);
        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimSellerNative(id);
        _assertClaimed(id, false, false, false, false);

        // A cancelled offer: nothing for the buyer named in it.
        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        id = _offer(P, 8000);
        vm.prank(seller);
        market.cancel(id);
        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimBuyerUsdc(id);
        vm.expectRevert(CourtMarket.NothingToClaim.selector);
        market.claimBuyerNative(id);
        _assertClaimed(id, false, false, false, false);
    }

    function test_Claim_AnyOrderEmptiesTheMarket() public {
        uint256 reserve = market.courtFee();
        uint256 refused = _disputed(P, 8000, true);
        _rule(refused, 0);
        for (uint256 seed; seed < 24; ++seed) {
            uint256 snapshot = vm.snapshotState();
            _claimAll(refused, seed, 1.6e6, 1e6, reserve, 0);
            vm.revertToState(snapshot);
        }
        _claimAll(refused, 1.6e6, 1e6, reserve, 0);

        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        uint256 overturned = _overturnedWithLowerFee();
        for (uint256 seed; seed < 24; ++seed) {
            uint256 snapshot = vm.snapshotState();
            _claimAll(overturned, seed, 0, 2.6e6, reserve - 0.03 ether, 0.03 ether);
            vm.revertToState(snapshot);
        }
    }

    function test_Order_CoversAllOrders() public pure {
        uint256 seen;
        for (uint256 seed; seed < 24; ++seed) {
            uint256[4] memory order = _order(seed);
            assertEq((1 << order[0]) | (1 << order[1]) | (1 << order[2]) | (1 << order[3]), 15);
            seen |= 1 << (order[0] * 64 + order[1] * 16 + order[2] * 4 + order[3]);
        }
        uint256 count;
        for (; seen != 0; seen &= seen - 1) {
            ++count;
        }
        assertEq(count, 24);
    }

    function test_Claim_BlockedBuyerDoesNotStopTheSeller() public {
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 0);
        usdc.setBlocked(buyer, true);
        vm.expectRevert(abi.encodeWithSelector(MockUSDC.Blocked.selector, buyer));
        market.claimBuyerUsdc(id);
        market.claimSellerUsdc(id);
        market.claimSellerNative(id);
        assertEq(usdc.balanceOf(seller), 100e6);
        assertEq(seller.balance, 10 ether);
        _assertClaimed(id, true, false, true, false);
        usdc.setBlocked(buyer, false);
        market.claimBuyerUsdc(id);
        assertEq(usdc.balanceOf(buyer), 100e6);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
    }

    function test_Claim_BlockedSellerDoesNotStopTheBuyer() public {
        uint256 reserve = market.courtFee();
        uint256 id = _overturnedWithLowerFee();
        usdc.setBlocked(seller, true);
        market.claimBuyerUsdc(id);
        market.claimBuyerNative(id);
        assertEq(usdc.balanceOf(buyer), 101.6e6);
        assertEq(buyer.balance, 10 ether);
        // The seller's native coin does not depend on the token either.
        market.claimSellerNative(id);
        assertEq(seller.balance, 10 ether - 0.03 ether);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
        assertEq(reserve, 0.06 ether);
    }

    function _contractBuyer() internal returns (CallbackReceiver receiver) {
        receiver = new CallbackReceiver(market);
        buyer = address(receiver);
        usdc.mint(buyer, 100e6);
    }

    function _contractSeller() internal returns (CallbackReceiver receiver) {
        receiver = new CallbackReceiver(market);
        seller = address(receiver);
        usdc.mint(seller, 100e6);
        vm.deal(seller, 10 ether);
    }

    function _contractBuyerWins() internal returns (CallbackReceiver receiver, uint256 id) {
        receiver = _contractBuyer();
        id = _offer(P, 8000);
        receiver.run(abi.encodeCall(market.buy, (id)));
        vm.warp(answerTime);
        vm.prank(seller);
        market.answer(id, 8000, SALT, true, "");
        receiver.run{value: market.courtFee()}(abi.encodeCall(market.dispute, (id, "")));
        _rule(id, 2);
    }

    function test_Claim_BuyerThatRejectsNativeStillGetsUsdc() public {
        // The reserve is above the fee, so the seller has a payout of their own.
        uint256 reserve = market.courtFee();
        CallbackReceiver receiver = _contractBuyer();
        uint256 id = _offer(P, 8000);
        receiver.run(abi.encodeCall(market.buy, (id)));
        vm.warp(answerTime);
        vm.prank(seller);
        market.answer(id, 8000, SALT, true, "");
        court.setFeePerJuror(0.01 ether);
        receiver.run{value: 0.03 ether}(abi.encodeCall(market.dispute, (id, "")));
        _rule(id, 2);

        receiver.setRejects(true);
        vm.expectRevert(CourtMarket.NativeTransferFailed.selector);
        market.claimBuyerNative(id);
        assertEq(usdc.balanceOf(buyer), 99e6);
        market.claimBuyerUsdc(id);
        assertEq(usdc.balanceOf(buyer), 101.6e6);
        assertEq(buyer.balance, 0);
        _assertClaimed(id, false, true, false, false);
        market.claimSellerNative(id);
        assertEq(seller.balance, 10 ether - 0.03 ether);
        vm.expectRevert(CourtMarket.NativeTransferFailed.selector);
        market.claimBuyerNative(id);
        receiver.setRejects(false);
        market.claimBuyerNative(id);
        assertEq(buyer.balance, 0.03 ether);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
        assertEq(reserve, 0.06 ether);
    }

    function test_Claim_BuyerWithBlockedUsdcStillGetsNative() public {
        uint256 id = _overturnedWithLowerFee();
        usdc.setBlocked(buyer, true);
        vm.expectRevert(abi.encodeWithSelector(MockUSDC.Blocked.selector, buyer));
        market.claimBuyerUsdc(id);
        market.claimBuyerNative(id);
        assertEq(buyer.balance, 10 ether);
        assertEq(usdc.balanceOf(buyer), 99e6);
        _assertClaimed(id, false, false, false, true);
        usdc.setBlocked(buyer, false);
        market.claimBuyerUsdc(id);
        assertEq(usdc.balanceOf(buyer), 101.6e6);
        assertEq(usdc.balanceOf(address(market)), 0);
    }

    function test_Claim_SellerThatRejectsNativeStillGetsUsdc() public {
        CallbackReceiver receiver = _contractSeller();
        uint256 fee = market.courtFee();
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 0);

        receiver.setRejects(true);
        vm.expectRevert(CourtMarket.NativeTransferFailed.selector);
        market.claimSellerNative(id);
        assertEq(usdc.balanceOf(seller), 98.4e6);
        market.claimSellerUsdc(id);
        assertEq(usdc.balanceOf(seller), 100e6);
        assertEq(seller.balance, 10 ether - fee);
        _assertClaimed(id, true, false, false, false);
        market.claimBuyerUsdc(id);
        assertEq(usdc.balanceOf(buyer), 100e6);
        receiver.setRejects(false);
        market.claimSellerNative(id);
        assertEq(seller.balance, 10 ether);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
    }

    function test_Claim_SellerWithBlockedUsdcStillGetsNative() public {
        uint256 fee = market.courtFee();
        uint256 id = _disputed(P, 8000, true);
        _rule(id, 0);
        usdc.setBlocked(seller, true);
        vm.expectRevert(abi.encodeWithSelector(MockUSDC.Blocked.selector, seller));
        market.claimSellerUsdc(id);
        market.claimSellerNative(id);
        assertEq(seller.balance, 10 ether);
        assertEq(usdc.balanceOf(seller), 98.4e6);
        _assertClaimed(id, false, false, true, false);
        market.claimBuyerUsdc(id);
        usdc.setBlocked(seller, false);
        market.claimSellerUsdc(id);
        assertEq(usdc.balanceOf(seller), 100e6);
        assertEq(usdc.balanceOf(address(market)), 0);
        assertEq(address(market).balance, 0);
        assertEq(fee, 0.06 ether);
    }

    function _assertStoppedByTheGuard(CallbackReceiver receiver) internal view {
        assertFalse(receiver.callbackSucceeded());
        assertEq(
            receiver.callbackError(),
            abi.encodePacked(ReentrancyGuard.ReentrancyGuardReentrantCall.selector),
            "stopped by the guard"
        );
    }

    function _fourClaims(uint256 id) internal view returns (bytes[4] memory) {
        return [
            abi.encodeCall(market.claimSellerUsdc, (id)),
            abi.encodeCall(market.claimBuyerUsdc, (id)),
            abi.encodeCall(market.claimSellerNative, (id)),
            abi.encodeCall(market.claimBuyerNative, (id))
        ];
    }

    /// A buyer that calls any of the four claims while it receives native coin gets its own payout only.
    function test_Claim_BuyerCallbackGainsNothing() public {
        (CallbackReceiver receiver, uint256 id) = _contractBuyerWins();
        // Another deal's money is in the market while the first is claimed.
        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        address named = buyer;
        buyer = makeAddr("other buyer");
        _offer(P, 8000);
        buyer = named;
        uint256 fee = market.courtFee();
        bytes[4] memory claims = _fourClaims(id);
        for (uint256 i; i < 4; ++i) {
            uint256 snapshot = vm.snapshotState();
            receiver.setCallback(claims[i]);
            market.claimBuyerNative(id);
            _assertStoppedByTheGuard(receiver);
            assertEq(buyer.balance, fee);
            assertEq(usdc.balanceOf(buyer), 100e6 - P);
            assertEq(usdc.balanceOf(address(market)), 2.6e6 + 1.6e6);
            assertEq(address(market).balance, fee);
            market.claimBuyerUsdc(id);
            assertEq(usdc.balanceOf(buyer), 100e6 - P + 2.6e6);
            assertEq(usdc.balanceOf(address(market)), 1.6e6);
            assertEq(address(market).balance, fee);
            vm.revertToState(snapshot);
        }
    }

    /// Every function that moves money is closed while a payout is being sent.
    function test_Claim_AllMoneyFunctionsAreGuarded() public {
        (CallbackReceiver receiver, uint256 id) = _contractBuyerWins();
        uint64 soon = uint64(block.timestamp + 1);
        bytes[9] memory calls = [
            abi.encodeCall(market.offer, (seller, QUESTION, SALT, P, soon, soon)),
            abi.encodeCall(market.buy, (id)),
            abi.encodeCall(market.cancel, (id)),
            abi.encodeCall(market.answer, (id, 8000, SALT, true, "")),
            abi.encodeCall(market.dispute, (id, "")),
            abi.encodeCall(market.claimSellerUsdc, (id)),
            abi.encodeCall(market.claimSellerNative, (id)),
            abi.encodeCall(market.claimBuyerUsdc, (id)),
            abi.encodeCall(market.claimBuyerNative, (id))
        ];
        for (uint256 i; i < calls.length; ++i) {
            uint256 snapshot = vm.snapshotState();
            receiver.setCallback(calls[i]);
            market.claimBuyerNative(id);
            _assertStoppedByTheGuard(receiver);
            vm.revertToState(snapshot);
        }
    }

    /// The seller's payout is guarded too: the seller here is a contract that cancels its offer.
    function test_Claim_SellerCallbackGainsNothing() public {
        CallbackReceiver receiver = new CallbackReceiver(market);
        usdc.mint(address(receiver), 1.6e6);
        _offer(P, 8000);
        uint256 fee = market.courtFee();
        receiver.run{value: fee}(abi.encodeCall(market.offer, (buyer, QUESTION, SALT, P, salesClose, answerTime)));
        receiver.run(abi.encodeCall(market.cancel, (2)));
        bytes[4] memory claims = _fourClaims(2);
        for (uint256 i; i < 4; ++i) {
            uint256 snapshot = vm.snapshotState();
            receiver.setCallback(claims[i]);
            market.claimSellerNative(2);
            _assertStoppedByTheGuard(receiver);
            assertEq(address(receiver).balance, fee);
            assertEq(usdc.balanceOf(address(receiver)), 0);
            assertEq(usdc.balanceOf(address(market)), 3.2e6);
            assertEq(address(market).balance, fee);
            market.claimSellerUsdc(2);
            assertEq(usdc.balanceOf(address(receiver)), 1.6e6);
            assertEq(usdc.balanceOf(address(market)), 1.6e6);
            assertEq(address(market).balance, fee);
            vm.revertToState(snapshot);
        }
    }

    // --------------------------------------------------------------- Fuzz

    /// Payouts equal deposits whatever the price, forecast, answer and ruling.
    function testFuzz_Payout_EqualsDeposits(
        uint256 price,
        uint16 probability,
        bool yes,
        uint256 path,
        uint256 newFeePerJuror,
        uint256 order
    ) public {
        price = bound(price, 1, MAX_PRICE / 5) * 5;
        probability = uint16(bound(probability, 0, 10_000));
        path = bound(path, 0, 5);
        uint256 reserve = market.courtFee();

        uint256 id;
        if (path == 5) {
            id = _sold(price, probability);
            vm.warp(answerTime + WINDOW);
        } else {
            id = _answered(price, probability, yes);
            if (path < 3) {
                court.setFeePerJuror(bound(newFeePerJuror, 0, 1 ether));
                uint256 fee = market.courtFee();
                vm.prank(buyer);
                market.dispute{value: fee}(id, "");
                _rule(id, path);
            } else if (path == 3) {
                uint256 fee = market.courtFee();
                vm.prank(buyer);
                market.dispute{value: fee}(id, "");
                vm.warp(block.timestamp + TIMEOUT);
            } else {
                vm.warp(block.timestamp + WINDOW);
            }
        }
        (bool ready, uint256 su, uint256 bu, uint256 sn, uint256 bn) = market.payouts(id);
        assertTrue(ready);
        assertEq(su + bu, price + price * 16 / 10);
        assertEq(sn + bn, reserve);
        _claimAll(id, bound(order, 0, 23), su, bu, sn, bn);
    }
}

/// @notice A deal with a dispute in the real court and the real USDC.e on a fork of Gnosis.
/// Skipped unless GNOSIS_RPC_URL is set.
contract CourtMarketForkTest is CourtMarketBase {
    address internal constant USDC_E = 0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0;
    address internal constant COURT = 0x9C1dA9A04925bDfDedf0f6421bC7EEa8305F9002;

    function setUp() public override {
        string memory rpc = vm.envOr("GNOSIS_RPC_URL", string(""));
        vm.skip(bytes(rpc).length == 0);
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 100);
        market = new CourtMarket(USDC_E, COURT, 21, 3, MAX_PRICE, WINDOW, WINDOW, TIMEOUT);
        salesClose = uint64(block.timestamp + 1 hours);
        answerTime = uint64(block.timestamp + 2 hours);
        usdc = MockUSDC(USDC_E);
        address[2] memory sides = [seller, buyer];
        for (uint256 i; i < 2; ++i) {
            deal(USDC_E, sides[i], 100e6);
            vm.deal(sides[i], 10 ether);
            vm.prank(sides[i]);
            IERC20(USDC_E).approve(address(market), type(uint256).max);
        }
    }

    function test_Fork_CourtOverturnsAFalseAnswer() public {
        uint256 fee = market.courtFee();
        assertGt(fee, 0);
        uint256 courtBefore = COURT.balance;
        uint256 id = _disputed(MAX_PRICE, 8000, true);
        assertEq(COURT.balance - courtBefore, fee, "the court got the fee");
        CourtCases.Case memory c = market.getCase(id);
        (bool ok, bytes memory data) = COURT.staticcall(abi.encodeWithSignature("disputes(uint256)", c.disputeId));
        assertTrue(ok);
        (uint256 subcourt, address arbitrated, uint256 choices) = abi.decode(data, (uint256, address, uint256));
        assertEq(subcourt, 21);
        assertEq(arbitrated, address(market));
        assertEq(choices, 2);

        vm.prank(COURT);
        market.rule(c.disputeId, 2);
        _claimAll(id, 0, 5.2e6, 0, fee);
    }

    function test_Fork_CourtRefuses() public {
        uint256 fee = market.courtFee();
        uint256 id = _disputed(MAX_PRICE, 8000, true);
        uint256 disputeId = market.getCase(id).disputeId;
        vm.prank(COURT);
        market.rule(disputeId, 0);
        _claimAll(id, 3.2e6, 2e6, fee, 0);
    }
}
