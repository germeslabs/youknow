// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";
import {IYouKnowMarketTypes} from "../src/interfaces/IYouKnowMarketTypes.sol";
import {IYouKnowMarket} from "../src/interfaces/IYouKnowMarket.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";
import {MockFalseToken, MockReentrantToken} from "./mocks/MockMisbehavingTokens.sol";

/// @dev Rounds, commits and purchases: docs/specs/contract.md, sections 2, 4 and 6.
contract YouKnowMarketTest is Test, IYouKnowMarketTypes {
    YouKnowMarket internal market;
    MockUSDC internal usdc;

    address internal organizer = makeAddr("organizer");
    address internal relayer = makeAddr("relayer");
    address internal priceSource = makeAddr("priceSource");
    address internal seller = makeAddr("seller");
    address internal otherSeller = makeAddr("otherSeller");
    address internal buyer = makeAddr("buyer");
    address internal otherBuyer = makeAddr("otherBuyer");

    bytes32 internal constant ETH = keccak256("ETH/USD");
    bytes32 internal constant SOL = keccak256("SOL/USD");
    bytes32 internal constant BTC = keccak256("BTC/USD");
    bytes32 internal constant USD = bytes32(0);

    uint64 internal constant DURATION = 55 minutes;
    uint64 internal constant REVEAL_WINDOW = 1 hours;
    uint64 internal constant VOID_DELAY = 6 hours;

    uint256 internal constant PRICE = 10_000_000; // 10 USDC
    uint256 internal constant COLLATERAL_PER_COPY = 16_000_000; // 1.6 of the price
    bytes32 internal constant HASH = keccak256("a hidden forecast");

    uint64 internal start;

    function setUp() public {
        vm.warp(1_800_000_000);
        usdc = new MockUSDC();
        vm.prank(organizer);
        market = new YouKnowMarket(address(usdc), priceSource, relayer);

        address[4] memory participants = [seller, otherSeller, buyer, otherBuyer];
        for (uint256 i = 0; i < participants.length; ++i) {
            usdc.mint(participants[i], 1_000_000_000);
            vm.prank(participants[i]);
            usdc.approve(address(market), type(uint256).max);
        }
        start = uint64(block.timestamp) + 5 minutes;
    }

    // ------------------------------------------------------------ Helpers

    function _basket() internal pure returns (bytes32[] memory assets) {
        assets = new bytes32[](2);
        assets[0] = ETH;
        assets[1] = SOL;
    }

    function _openRound() internal returns (uint256 roundId) {
        vm.prank(organizer);
        roundId = market.openRound(start, DURATION, _basket(), USD, REVEAL_WINDOW, VOID_DELAY);
    }

    function _commit(address who, uint256 roundId, uint256 copies) internal returns (uint256 entryId) {
        vm.prank(who);
        entryId = market.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY * copies);
    }

    function _expectBadSchedule(uint64 start_, uint64 duration, uint64 revealWindow, uint64 voidDelay) internal {
        vm.prank(organizer);
        vm.expectRevert(BadSchedule.selector);
        market.openRound(start_, duration, _basket(), USD, revealWindow, voidDelay);
    }

    function _expectBadBasket(bytes32[] memory assets) internal {
        vm.prank(organizer);
        vm.expectRevert(BadBasket.selector);
        market.openRound(start, DURATION, assets, USD, REVEAL_WINDOW, VOID_DELAY);
    }

    // -------------------------------------------------------- Constructor

    function test_Constructor_SetsRolesAndConstants() public view {
        assertEq(market.usdc(), address(usdc));
        assertEq(market.priceSource(), priceSource);
        assertEq(market.relayer(), relayer);
        assertEq(market.organizer(), organizer, "the deployer is the organizer");

        assertEq(market.MAX_ASSETS(), 16);
        assertEq(market.PRICE_STEP(), 5);
        assertEq(market.COLLATERAL_NUM(), 16);
        assertEq(market.COLLATERAL_DEN(), 10);
        assertEq(market.MAX_SPAN(), 30 days);
        assertEq(market.MIN_WINDOW(), 60);
        assertEq(market.SCORE_SCALE(), 1e10);
        assertEq(market.UNREVEALED_SCORE(), -16e9);
        assertEq(market.MIN_PROBABILITY(), 2_000);
        assertEq(market.MAX_PROBABILITY(), 8_000);
    }

    function test_Constructor_RejectsZeroAddresses() public {
        vm.expectRevert(ZeroAddress.selector);
        new YouKnowMarket(address(0), priceSource, relayer);
        vm.expectRevert(ZeroAddress.selector);
        new YouKnowMarket(address(usdc), address(0), relayer);
        vm.expectRevert(ZeroAddress.selector);
        new YouKnowMarket(address(usdc), priceSource, address(0));
    }

    // ---------------------------------------------------------- openRound

    function test_OpenRound_StoresTheRoundAndEmits() public {
        vm.expectEmit(address(market));
        emit RoundOpened(1, start, start + DURATION, _basket(), USD, REVEAL_WINDOW, VOID_DELAY);
        uint256 roundId = _openRound();

        assertEq(roundId, 1, "round ids start at 1");
        assertEq(market.roundCount(), 1);

        Round memory round = market.getRound(roundId);
        assertEq(round.start, start);
        assertEq(round.end, start + DURATION);
        assertEq(round.revealWindow, REVEAL_WINDOW);
        assertEq(round.voidDelay, VOID_DELAY);
        assertEq(round.settledAt, 0);
        assertEq(uint8(round.status), uint8(RoundStatus.Open));
        assertEq(round.outcomes, 0);
        assertEq(round.benchmark, USD);
        assertEq(round.assets.length, 2);
        assertEq(round.assets[0], ETH);
        assertEq(round.assets[1], SOL);

        assertEq(_openRound(), 2);
    }

    function test_OpenRound_OnlyOrganizer() public {
        vm.prank(relayer);
        vm.expectRevert(NotOrganizer.selector);
        market.openRound(start, DURATION, _basket(), USD, REVEAL_WINDOW, VOID_DELAY);
    }

    function test_OpenRound_RejectsBadSchedule() public {
        uint64 nowTs = uint64(block.timestamp);

        _expectBadSchedule(nowTs, DURATION, REVEAL_WINDOW, VOID_DELAY); // starts now
        _expectBadSchedule(nowTs - 1, DURATION, REVEAL_WINDOW, VOID_DELAY); // starts in the past
        _expectBadSchedule(nowTs + 30 days + 1, DURATION, REVEAL_WINDOW, VOID_DELAY); // lead time too long

        _expectBadSchedule(start, 0, REVEAL_WINDOW, VOID_DELAY);
        _expectBadSchedule(start, 30 days + 1, REVEAL_WINDOW, VOID_DELAY);

        _expectBadSchedule(start, DURATION, 59, VOID_DELAY);
        _expectBadSchedule(start, DURATION, 30 days + 1, VOID_DELAY);
        _expectBadSchedule(start, DURATION, REVEAL_WINDOW, 59);
        _expectBadSchedule(start, DURATION, REVEAL_WINDOW, 30 days + 1);
    }

    function test_OpenRound_AcceptsScheduleLimits() public {
        uint64 nowTs = uint64(block.timestamp);
        vm.startPrank(organizer);
        market.openRound(nowTs + 1, 1, _basket(), USD, 60, 60);
        market.openRound(nowTs + 30 days, 30 days, _basket(), USD, 30 days, 30 days);
        vm.stopPrank();
        assertEq(market.roundCount(), 2);
    }

    function test_OpenRound_RejectsBadBasket() public {
        _expectBadBasket(new bytes32[](0));

        // One asset more than the 16 outcome bits can hold. The feeds are real ones, so that only
        // the limit can reject the basket.
        bytes32[] memory tooMany = new bytes32[](17);
        for (uint256 i = 0; i < 17; ++i) {
            tooMany[i] = keccak256(abi.encode("feed", i));
        }
        _expectBadBasket(tooMany);

        bytes32[] memory duplicate = new bytes32[](3);
        duplicate[0] = ETH;
        duplicate[1] = SOL;
        duplicate[2] = ETH;
        _expectBadBasket(duplicate);

        bytes32[] memory zeroFeed = _basket();
        zeroFeed[1] = bytes32(0);
        _expectBadBasket(zeroFeed);
    }

    function test_OpenRound_AcceptsSixteenAssets() public {
        bytes32[] memory assets = new bytes32[](16);
        for (uint256 i = 0; i < 16; ++i) {
            assets[i] = keccak256(abi.encode("feed", i));
        }
        vm.prank(organizer);
        uint256 roundId = market.openRound(start, DURATION, assets, USD, REVEAL_WINDOW, VOID_DELAY);
        assertEq(market.getRound(roundId).assets.length, 16);
    }

    /// Required test 6: a round with its benchmark in the basket is not created.
    function test_OpenRound_RejectsBenchmarkInBasket() public {
        vm.prank(organizer);
        vm.expectRevert(BenchmarkInBasket.selector);
        market.openRound(start, DURATION, _basket(), SOL, REVEAL_WINDOW, VOID_DELAY);
    }

    /// A zero feed is reported as a bad basket even when another asset is the benchmark.
    function test_OpenRound_ChecksBasketBeforeBenchmark() public {
        bytes32[] memory assets = new bytes32[](2);
        assets[0] = BTC;
        assets[1] = bytes32(0);
        vm.prank(organizer);
        vm.expectRevert(BadBasket.selector);
        market.openRound(start, DURATION, assets, BTC, REVEAL_WINDOW, VOID_DELAY);
    }

    function test_OpenRound_AcceptsAnotherBenchmark() public {
        vm.prank(organizer);
        uint256 roundId = market.openRound(start, DURATION, _basket(), BTC, REVEAL_WINDOW, VOID_DELAY);
        assertEq(market.getRound(roundId).benchmark, BTC);
    }

    // ----------------------------------------------------- commitForecast

    function test_Commit_StoresTheEntryTakesCollateralAndEmits() public {
        uint256 roundId = _openRound();
        uint256 collateral = COLLATERAL_PER_COPY * 3;
        uint256 sellerBefore = usdc.balanceOf(seller);

        vm.expectEmit(address(market));
        emit ForecastCommitted(roundId, 1, seller, HASH, PRICE, collateral, 3);
        uint256 entryId = _commit(seller, roundId, 3);

        assertEq(entryId, 1, "entry ids start at 1");
        assertEq(market.entryCount(), 1);
        assertEq(market.entryIdOf(roundId, seller), entryId);
        assertEq(market.maxCopies(entryId), 3);

        Entry memory entry = market.getEntry(entryId);
        assertEq(entry.seller, seller);
        assertEq(entry.roundId, roundId);
        assertEq(uint8(entry.status), uint8(EntryStatus.Committed));
        assertFalse(entry.payoutClaimed);
        assertEq(entry.commitHash, HASH);
        assertEq(entry.price, PRICE);
        assertEq(entry.collateral, collateral);
        assertEq(entry.sold, 0);
        assertEq(entry.score, 0);

        assertEq(usdc.balanceOf(seller), sellerBefore - collateral, "committing costs only the collateral");
        assertEq(usdc.balanceOf(address(market)), collateral);
        assertEq(market.escrowed(), collateral);
    }

    function test_Commit_RejectsUnknownRound() public {
        vm.prank(seller);
        vm.expectRevert(UnknownRound.selector);
        market.commitForecast(1, HASH, PRICE, COLLATERAL_PER_COPY);
    }

    /// Required test 3: commits at or after the start are rejected.
    function test_Commit_ClosesAtTheStart() public {
        uint256 roundId = _openRound();

        vm.warp(start - 1);
        _commit(seller, roundId, 1);

        vm.warp(start);
        vm.prank(otherSeller);
        vm.expectRevert(RoundStarted.selector);
        market.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY);

        vm.warp(start + DURATION + 1);
        vm.prank(otherSeller);
        vm.expectRevert(RoundStarted.selector);
        market.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY);
    }

    function test_Commit_OneEntryPerSellerPerRound() public {
        uint256 roundId = _openRound();
        _commit(seller, roundId, 1);

        vm.prank(seller);
        vm.expectRevert(AlreadyCommitted.selector);
        market.commitForecast(roundId, keccak256("another forecast"), PRICE, COLLATERAL_PER_COPY);

        // The same seller can commit in another round, and another seller in this one.
        uint256 nextRound = _openRound();
        assertEq(_commit(seller, nextRound, 1), 2);
        assertEq(_commit(otherSeller, roundId, 1), 3);
        assertEq(market.entryIdOf(roundId, seller), 1);
        assertEq(market.entryIdOf(nextRound, seller), 2);
        assertEq(market.entryIdOf(roundId, otherSeller), 3);
    }

    function test_Commit_RejectsZeroHash() public {
        uint256 roundId = _openRound();
        vm.prank(seller);
        vm.expectRevert(ZeroHash.selector);
        market.commitForecast(roundId, bytes32(0), PRICE, COLLATERAL_PER_COPY);
    }

    function test_Commit_RejectsBadPrice() public {
        uint256 roundId = _openRound();
        // The last price is a multiple of 5 just above the uint128 range, so that only the range rejects it.
        uint256[4] memory prices = [uint256(0), 4, 10_000_001, uint256(type(uint128).max) + 5];
        for (uint256 i = 0; i < prices.length; ++i) {
            vm.prank(seller);
            vm.expectRevert(BadPrice.selector);
            market.commitForecast(roundId, HASH, prices[i], type(uint128).max);
        }
    }

    function test_Commit_RejectsBadCollateral() public {
        uint256 roundId = _openRound();

        vm.prank(seller);
        vm.expectRevert(BadCollateral.selector);
        market.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY - 1); // not one whole copy

        vm.prank(seller);
        vm.expectRevert(BadCollateral.selector);
        market.commitForecast(roundId, HASH, PRICE, uint256(type(uint128).max) + 1);
    }

    /// The smallest price is 5 base units, and its collateral of 8 is whole.
    function test_Commit_AcceptsTheSmallestPrice() public {
        uint256 roundId = _openRound();
        vm.prank(seller);
        uint256 entryId = market.commitForecast(roundId, HASH, 5, 8);
        assertEq(market.maxCopies(entryId), 1);

        vm.prank(otherSeller);
        vm.expectRevert(BadCollateral.selector);
        market.commitForecast(roundId, HASH, 5, 7);
    }

    /// Collateral above a whole number of copies is accepted and does not add a copy.
    function test_Commit_AcceptsCollateralAboveWholeCopies() public {
        uint256 roundId = _openRound();
        uint256 collateral = COLLATERAL_PER_COPY * 2 + COLLATERAL_PER_COPY - 1;
        vm.prank(seller);
        uint256 entryId = market.commitForecast(roundId, HASH, PRICE, collateral);

        assertEq(market.maxCopies(entryId), 2);
        assertEq(market.getEntry(entryId).collateral, collateral);
        assertEq(market.escrowed(), collateral);
    }

    function test_Commit_RevertsWithoutAllowance() public {
        uint256 roundId = _openRound();
        address stranger = makeAddr("stranger");
        usdc.mint(stranger, COLLATERAL_PER_COPY);

        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(
                IERC20Errors.ERC20InsufficientAllowance.selector, address(market), 0, COLLATERAL_PER_COPY
            )
        );
        market.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY);

        assertEq(market.entryCount(), 0, "a failed transfer leaves no entry");
        assertEq(market.escrowed(), 0);
    }

    // -------------------------------------------------------- buyForecast

    function test_Buy_TakesThePriceRecordsThePurchaseAndEmits() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 2);
        uint256 buyerBefore = usdc.balanceOf(buyer);

        vm.expectEmit(address(market));
        emit ForecastBought(roundId, entryId, buyer, PRICE, 1);
        vm.prank(buyer);
        market.buyForecast(entryId);

        assertEq(uint8(market.purchaseOf(entryId, buyer)), uint8(PurchaseStatus.Bought));
        assertEq(uint8(market.purchaseOf(entryId, otherBuyer)), uint8(PurchaseStatus.None));
        assertEq(market.getEntry(entryId).sold, 1);
        assertEq(usdc.balanceOf(buyer), buyerBefore - PRICE);
        assertEq(market.escrowed(), COLLATERAL_PER_COPY * 2 + PRICE);
        assertEq(usdc.balanceOf(address(market)), market.escrowed());

        vm.expectEmit(address(market));
        emit ForecastBought(roundId, entryId, otherBuyer, PRICE, 2);
        vm.prank(otherBuyer);
        market.buyForecast(entryId);
        assertEq(market.getEntry(entryId).sold, 2);
    }

    function test_Buy_RejectsUnknownEntry() public {
        vm.prank(buyer);
        vm.expectRevert(UnknownEntry.selector);
        market.buyForecast(1);
    }

    /// Required test 3: purchases at or after the start are rejected.
    function test_Buy_ClosesAtTheStart() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 2);

        vm.warp(start - 1);
        vm.prank(buyer);
        market.buyForecast(entryId);

        vm.warp(start);
        vm.prank(otherBuyer);
        vm.expectRevert(RoundStarted.selector);
        market.buyForecast(entryId);
    }

    function test_Buy_OneCopyPerBuyer() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 2);

        vm.startPrank(buyer);
        market.buyForecast(entryId);
        vm.expectRevert(AlreadyBought.selector);
        market.buyForecast(entryId);
        vm.stopPrank();

        assertEq(market.getEntry(entryId).sold, 1);
    }

    /// Required test 4: a copy beyond the collateral is not sold.
    function test_Buy_StopsAtTheCopyLimit() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 1);

        vm.prank(buyer);
        market.buyForecast(entryId);

        vm.prank(otherBuyer);
        vm.expectRevert(SoldOut.selector);
        market.buyForecast(entryId);

        assertEq(market.getEntry(entryId).sold, 1);
        assertEq(market.escrowed(), COLLATERAL_PER_COPY + PRICE);
    }

    /// A seller may buy their own entry; no rule forbids it.
    function test_Buy_SellerMayBuyOwnEntry() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 1);

        vm.prank(seller);
        market.buyForecast(entryId);
        assertEq(uint8(market.purchaseOf(entryId, seller)), uint8(PurchaseStatus.Bought));
    }

    // --------------------------------------------------------------- Read

    function test_Read_UnknownIdsReturnEmptyStructs() public view {
        assertEq(uint8(market.getRound(1).status), uint8(RoundStatus.None));
        assertEq(uint8(market.getEntry(1).status), uint8(EntryStatus.None));
        assertEq(market.entryIdOf(1, seller), 0);
    }

    function test_Read_MaxCopiesRejectsUnknownEntry() public {
        vm.expectRevert(UnknownEntry.selector);
        market.maxCopies(1);
    }

    /// The test vector from the specification.
    function test_Read_CommitHashMatchesTheSpecification() public view {
        uint16[] memory probs = new uint16[](2);
        probs[0] = 6_200;
        probs[1] = 4_500;
        bytes32 hash = market.commitHashOf(
            1,
            0x1111111111111111111111111111111111111111,
            probs,
            0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f
        );
        assertEq(hash, 0x2a3512e2b565fc42c04225799733794346dcedacbb1d45627d774a884df0c275);
    }

    function test_Read_CommitHashDependsOnTheSeller() public view {
        uint16[] memory probs = new uint16[](1);
        probs[0] = 6_000;
        assertNotEq(market.commitHashOf(1, seller, probs, HASH), market.commitHashOf(1, otherSeller, probs, HASH));
    }

    function test_Read_SellerShare() public {
        assertEq(market.sellerShare(PRICE, 8_560_000_000), 8_560_000);
        assertEq(market.sellerShare(PRICE, -15_040_000_000), -15_040_000);
        assertEq(market.sellerShare(5, -15_040_000_000), -8);
        assertEq(market.sellerShare(PRICE, 0), 0);

        vm.expectRevert(BadPrice.selector);
        market.sellerShare(uint256(type(uint128).max) + 1, 0);
        vm.expectRevert(BadScore.selector);
        market.sellerShare(PRICE, int256(type(int64).max) + 1);
        vm.expectRevert(BadScore.selector);
        market.sellerShare(PRICE, int256(type(int64).min) - 1);
    }

    /// The app takes its ABI from the interface, so the contract must expose the same functions.
    function test_Interface_SelectorsMatch() public view {
        assertEq(YouKnowMarket.openRound.selector, IYouKnowMarket.openRound.selector);
        assertEq(YouKnowMarket.commitForecast.selector, IYouKnowMarket.commitForecast.selector);
        assertEq(YouKnowMarket.buyForecast.selector, IYouKnowMarket.buyForecast.selector);
        assertEq(YouKnowMarket.getRound.selector, IYouKnowMarket.getRound.selector);
        assertEq(YouKnowMarket.getEntry.selector, IYouKnowMarket.getEntry.selector);
        assertEq(YouKnowMarket.maxCopies.selector, IYouKnowMarket.maxCopies.selector);
        assertEq(YouKnowMarket.commitHashOf.selector, IYouKnowMarket.commitHashOf.selector);
        assertEq(YouKnowMarket.sellerShare.selector, IYouKnowMarket.sellerShare.selector);
        assertEq(YouKnowMarket.settleRound.selector, IYouKnowMarket.settleRound.selector);
        assertEq(YouKnowMarket.voidRound.selector, IYouKnowMarket.voidRound.selector);
        assertEq(YouKnowMarket.revealForecast.selector, IYouKnowMarket.revealForecast.selector);
        assertEq(YouKnowMarket.markUnrevealed.selector, IYouKnowMarket.markUnrevealed.selector);
        assertEq(YouKnowMarket.claimRefund.selector, IYouKnowMarket.claimRefund.selector);
        assertEq(YouKnowMarket.claimRefundFor.selector, IYouKnowMarket.claimRefundFor.selector);
        assertEq(YouKnowMarket.claimPayout.selector, IYouKnowMarket.claimPayout.selector);
        assertEq(YouKnowMarket.claimPayoutFor.selector, IYouKnowMarket.claimPayoutFor.selector);
        assertEq(YouKnowMarket.revealDeadline.selector, IYouKnowMarket.revealDeadline.selector);
        assertEq(YouKnowMarket.claimableRefund.selector, IYouKnowMarket.claimableRefund.selector);
        assertEq(YouKnowMarket.claimablePayout.selector, IYouKnowMarket.claimablePayout.selector);

        // Getters of public state are reached through the interface type.
        IYouKnowMarket viaInterface = IYouKnowMarket(address(market));
        assertEq(viaInterface.entryIdOf(1, seller), 0);
        assertEq(uint8(viaInterface.purchaseOf(1, buyer)), uint8(PurchaseStatus.None));
        assertEq(viaInterface.roundCount(), 0);
        assertEq(viaInterface.entryCount(), 0);
        assertEq(viaInterface.escrowed(), 0);
        assertEq(viaInterface.usdc(), address(usdc));
        assertEq(viaInterface.priceSource(), priceSource);
        assertEq(viaInterface.organizer(), organizer);
        assertEq(viaInterface.relayer(), relayer);
        assertEq(viaInterface.MAX_ASSETS(), 16);
        assertEq(viaInterface.PRICE_STEP(), 5);
        assertEq(viaInterface.COLLATERAL_NUM(), 16);
        assertEq(viaInterface.COLLATERAL_DEN(), 10);
        assertEq(viaInterface.MAX_SPAN(), 30 days);
        assertEq(viaInterface.MIN_WINDOW(), 60);
        assertEq(viaInterface.SCORE_SCALE(), 1e10);
        assertEq(viaInterface.UNREVEALED_SCORE(), -16e9);
        assertEq(viaInterface.MIN_PROBABILITY(), 2_000);
        assertEq(viaInterface.MAX_PROBABILITY(), 8_000);
    }

    // -------------------------------------------------------- Check order

    /// Checks run in the order the specification lists them.
    function test_Order_CommitChecks() public {
        uint256 roundId = _openRound();
        _commit(seller, roundId, 1);

        // An unknown round wins over everything else.
        vm.prank(seller);
        vm.expectRevert(UnknownRound.selector);
        market.commitForecast(99, bytes32(0), 0, 0);

        // A second entry wins over a zero hash, a bad price and a bad collateral.
        vm.prank(seller);
        vm.expectRevert(AlreadyCommitted.selector);
        market.commitForecast(roundId, bytes32(0), 0, 0);

        vm.startPrank(otherSeller);
        vm.expectRevert(ZeroHash.selector);
        market.commitForecast(roundId, bytes32(0), 0, 0);
        vm.expectRevert(BadPrice.selector);
        market.commitForecast(roundId, HASH, 0, 0);
        vm.expectRevert(BadCollateral.selector);
        market.commitForecast(roundId, HASH, PRICE, 0);
        vm.stopPrank();

        // After the start, the closed round wins over all of them.
        vm.warp(start);
        vm.prank(seller);
        vm.expectRevert(RoundStarted.selector);
        market.commitForecast(roundId, bytes32(0), 0, 0);
    }

    function test_Order_BuyChecks() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 1);
        vm.prank(buyer);
        market.buyForecast(entryId);

        // A buyer who already holds a copy of a sold-out entry is told so.
        vm.prank(buyer);
        vm.expectRevert(AlreadyBought.selector);
        market.buyForecast(entryId);

        vm.warp(start);
        vm.prank(buyer);
        vm.expectRevert(RoundStarted.selector);
        market.buyForecast(entryId);
        vm.prank(otherBuyer);
        vm.expectRevert(RoundStarted.selector);
        market.buyForecast(entryId);
    }

    function test_Order_OpenRoundChecks() public {
        bytes32[] memory duplicateWithBenchmark = new bytes32[](3);
        duplicateWithBenchmark[0] = BTC;
        duplicateWithBenchmark[1] = ETH;
        duplicateWithBenchmark[2] = ETH;

        // A stranger is rejected before anything is validated.
        vm.expectRevert(NotOrganizer.selector);
        market.openRound(0, 0, duplicateWithBenchmark, BTC, 0, 0);

        vm.startPrank(organizer);
        vm.expectRevert(BadSchedule.selector);
        market.openRound(0, 0, duplicateWithBenchmark, BTC, 0, 0);
        // A duplicate is a bad basket even when another asset is the benchmark.
        vm.expectRevert(BadBasket.selector);
        market.openRound(start, DURATION, duplicateWithBenchmark, BTC, REVEAL_WINDOW, VOID_DELAY);
        vm.stopPrank();
    }

    // -------------------------------------------------- Misbehaving tokens

    function test_Buy_RevertsWithoutAllowance() public {
        uint256 roundId = _openRound();
        uint256 entryId = _commit(seller, roundId, 1);
        address stranger = makeAddr("stranger");
        usdc.mint(stranger, PRICE);

        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(market), 0, PRICE)
        );
        market.buyForecast(entryId);

        assertEq(uint8(market.purchaseOf(entryId, stranger)), uint8(PurchaseStatus.None));
        assertEq(market.getEntry(entryId).sold, 0);
        assertEq(market.escrowed(), COLLATERAL_PER_COPY);
    }

    /// A transfer that reports failure by returning false reverts the call.
    function test_Token_ReturningFalseReverts() public {
        MockFalseToken token = new MockFalseToken();
        vm.prank(organizer);
        YouKnowMarket other = new YouKnowMarket(address(token), priceSource, relayer);
        vm.prank(organizer);
        uint256 roundId = other.openRound(start, DURATION, _basket(), USD, REVEAL_WINDOW, VOID_DELAY);

        vm.prank(seller);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(token)));
        other.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY);
        assertEq(other.entryCount(), 0);
        assertEq(other.escrowed(), 0);
    }

    /// A token that calls back into the market during the transfer cannot commit or buy again.
    function test_Token_ReentryIsRejected() public {
        MockReentrantToken token = new MockReentrantToken();
        vm.prank(organizer);
        YouKnowMarket other = new YouKnowMarket(address(token), priceSource, relayer);
        vm.prank(organizer);
        uint256 roundId = other.openRound(start, DURATION, _basket(), USD, REVEAL_WINDOW, VOID_DELAY);

        token.setCallback(abi.encodeCall(YouKnowMarket.commitForecast, (roundId, HASH, PRICE, COLLATERAL_PER_COPY)));
        vm.prank(seller);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        other.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY);

        token.setCallback("");
        vm.prank(seller);
        uint256 entryId = other.commitForecast(roundId, HASH, PRICE, COLLATERAL_PER_COPY);

        token.setCallback(abi.encodeCall(YouKnowMarket.buyForecast, (entryId)));
        vm.prank(buyer);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        other.buyForecast(entryId);
        assertEq(other.getEntry(entryId).sold, 0);
    }

    // --------------------------------------------------------------- Fuzz

    /// The copy limit is the collateral divided by 1.6 of the price, and the escrow always equals the balance.
    function testFuzz_CopyLimitAndEscrow(uint64 priceSteps, uint8 copies, uint64 extra, uint8 buyers) public {
        uint256 price = bound(uint256(priceSteps), 1, 20_000_000) * 5;
        uint256 perCopy = price * 16 / 10;
        uint256 wanted = bound(uint256(copies), 1, 5);
        uint256 collateral = perCopy * wanted + bound(uint256(extra), 0, perCopy - 1);
        uint256 attempts = bound(uint256(buyers), 0, 8);

        uint256 roundId = _openRound();
        usdc.mint(seller, collateral);
        vm.prank(seller);
        uint256 entryId = market.commitForecast(roundId, HASH, price, collateral);
        assertEq(market.maxCopies(entryId), wanted);

        uint256 sold = 0;
        for (uint256 i = 0; i < attempts; ++i) {
            address who = address(uint160(0xB0000 + i));
            usdc.mint(who, price);
            vm.startPrank(who);
            usdc.approve(address(market), price);
            if (sold == wanted) vm.expectRevert(SoldOut.selector);
            market.buyForecast(entryId);
            vm.stopPrank();
            if (sold < wanted) ++sold;
        }

        assertEq(market.getEntry(entryId).sold, sold);
        assertEq(market.escrowed(), collateral + price * sold);
        assertEq(usdc.balanceOf(address(market)), market.escrowed());
    }
}
