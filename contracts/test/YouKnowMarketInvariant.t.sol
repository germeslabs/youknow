// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";
import {IYouKnowMarketTypes} from "../src/interfaces/IYouKnowMarketTypes.sol";
import {IPriceSource} from "../src/interfaces/IPriceSource.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";
import {MockPriceSource} from "./mocks/MockPriceSource.sol";

/// @dev Plays the market for the invariant test: several rounds at once, wallets that both sell and buy,
/// both ways to pay, and every call in the order the fuzzer picks. It keeps its own ledger of what went
/// into each entry and what came out of it.
contract MarketHandler is Test, IYouKnowMarketTypes {
    YouKnowMarket public market;
    MockUSDC public usdc;
    MockPriceSource public source;
    address public organizer;
    address public relayer;

    uint256 internal constant WALLETS = 5;
    bytes32 internal constant BENCHMARK = keccak256("BTC/USD");
    bytes32 internal constant TRANSFER_TYPEHASH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    uint256[] public roundIds;
    uint256[] public entryIds;
    mapping(uint256 entryId => uint256) public paidIn;
    mapping(uint256 entryId => uint256) public paidOut;
    mapping(uint256 entryId => uint16[]) internal _probsOf;
    mapping(uint256 entryId => bytes32) internal _saltOf;
    uint256 internal _nonce;

    /// @dev Payments that reached the market outside its functions, and how much of them it still holds.
    struct Intercepted {
        Authorization auth;
        uint256 value;
        bool returned;
    }

    Intercepted[] internal _intercepted;
    uint256 public interceptedHeld;
    uint256 public returnsMade;

    /// @dev What the run reached, so that the test can tell a real run from an empty one.
    uint256 public signedCommits;
    uint256 public directCommits;
    uint256 public signedBuys;
    uint256 public directBuys;

    constructor(YouKnowMarket market_, MockUSDC usdc_, MockPriceSource source_, address organizer_, address relayer_) {
        market = market_;
        usdc = usdc_;
        source = source_;
        organizer = organizer_;
        relayer = relayer_;
        for (uint256 i = 0; i < WALLETS; ++i) {
            address wallet = vm.addr(_key(i));
            usdc.mint(wallet, 1e15);
            vm.prank(wallet);
            usdc.approve(address(market), type(uint256).max);
        }
    }

    function roundTotal() external view returns (uint256) {
        return roundIds.length;
    }

    function entryTotal() external view returns (uint256) {
        return entryIds.length;
    }

    // ---------------------------------------------------------------- Actions

    function openRound(uint256 assetSeed, bool withBenchmark, uint256 delay, uint256 duration) external {
        if (roundIds.length == 40) return;
        bytes32[] memory assets = new bytes32[](bound(assetSeed, 1, 16));
        for (uint256 i = 0; i < assets.length; ++i) {
            assets[i] = keccak256(abi.encode("feed", i));
        }
        uint64 start = uint64(block.timestamp + bound(delay, 1, 2 hours));
        vm.prank(organizer);
        uint256 roundId = market.openRound(
            start, uint64(bound(duration, 1, 2 hours)), assets, withBenchmark ? BENCHMARK : bytes32(0), 1 hours, 6 hours
        );
        roundIds.push(roundId);
    }

    struct Draft {
        uint256 roundId;
        uint256 key;
        uint64 start;
        uint16[] probs;
        bytes32 salt;
        uint256 price;
        uint256 collateral;
    }

    function commit(uint256 walletSeed, uint256 roundSeed, uint256 price, uint256 copies, bool signed, bool wrongLength)
        external
    {
        if (roundIds.length == 0) return;
        Draft memory draft = _draft(walletSeed, roundSeed, wrongLength);
        draft.price = bound(price, 1, 20_000_000) * 5;
        draft.collateral = draft.price * 16 / 10 * bound(copies, 1, 4);

        (bool done, uint256 entryId) = _submit(draft, signed);
        if (!done) return;
        entryIds.push(entryId);
        paidIn[entryId] = draft.collateral;
        _probsOf[entryId] = draft.probs;
        _saltOf[entryId] = draft.salt;
    }

    function _draft(uint256 walletSeed, uint256 roundSeed, bool wrongLength)
        internal
        view
        returns (Draft memory draft)
    {
        draft.roundId = roundIds[roundSeed % roundIds.length];
        draft.key = _key(walletSeed % WALLETS);
        draft.salt = bytes32(roundSeed);
        Round memory round = market.getRound(draft.roundId);
        draft.start = round.start;
        // A forecast of the wrong length can be sold but never revealed.
        draft.probs = new uint16[](wrongLength ? round.assets.length + 1 : round.assets.length);
        for (uint256 i = 0; i < draft.probs.length; ++i) {
            draft.probs[i] = uint16(uint256(keccak256(abi.encode(walletSeed, roundSeed, i))) % 10_001);
        }
    }

    function _submit(Draft memory draft, bool signed) internal returns (bool done, uint256 entryId) {
        address seller = vm.addr(draft.key);
        bytes32 hash = market.commitHashOf(draft.roundId, seller, draft.probs, draft.salt);
        if (signed) {
            // A signed commit is paid by an authorization whose nonce names the commit.
            bytes32 nonce = market.commitNonceOf(draft.roundId, hash, draft.price, draft.collateral);
            Authorization memory auth = _sign(draft.key, draft.collateral, draft.start, nonce);
            vm.prank(relayer);
            try market.commitForecastWithAuthorization(
                draft.roundId, hash, draft.price, draft.collateral, auth
            ) returns (
                uint256 id
            ) {
                ++signedCommits;
                return (true, id);
            } catch (bytes memory reason) {
                _expect(reason, RoundStarted.selector, AlreadyCommitted.selector, bytes4(0));
            }
        } else {
            vm.prank(seller);
            try market.commitForecast(draft.roundId, hash, draft.price, draft.collateral) returns (uint256 id) {
                ++directCommits;
                return (true, id);
            } catch (bytes memory reason) {
                _expect(reason, RoundStarted.selector, AlreadyCommitted.selector, bytes4(0));
            }
        }
    }

    function buy(uint256 walletSeed, uint256 entrySeed, bool signed) external {
        if (entryIds.length == 0) return;
        uint256 entryId = entryIds[entrySeed % entryIds.length];
        uint256 key = _key(walletSeed % WALLETS);
        Entry memory entry = market.getEntry(entryId);

        if (signed) {
            Authorization memory auth = _authorize(key, entry.price, market.getRound(entry.roundId).start);
            vm.prank(relayer);
            try market.buyForecastWithAuthorization(entryId, auth) {
                ++signedBuys;
            } catch (bytes memory reason) {
                _expect(reason, RoundStarted.selector, AlreadyBought.selector, SoldOut.selector);
                return;
            }
        } else {
            vm.prank(vm.addr(key));
            try market.buyForecast(entryId) {
                ++directBuys;
            } catch (bytes memory reason) {
                _expect(reason, RoundStarted.selector, AlreadyBought.selector, SoldOut.selector);
                return;
            }
        }
        paidIn[entryId] += entry.price;
    }

    function settle(uint256 roundSeed, uint256 priceSeed) external {
        if (roundIds.length == 0) return;
        uint256 roundId = roundIds[roundSeed % roundIds.length];
        Round memory round = market.getRound(roundId);
        uint256 feeds = round.assets.length + (round.benchmark == bytes32(0) ? 0 : 1);
        // Prices are set right before the call, so rounds that share a moment do not disturb each other.
        source.setPrices(round.start, _prices(feeds, round.start, priceSeed));
        source.setPrices(round.end, _prices(feeds, round.end, ~priceSeed));
        try market.settleRound(roundId, new bytes[](0), new bytes[](0)) {} catch {}
    }

    function voidRound(uint256 roundSeed) external {
        if (roundIds.length == 0) return;
        try market.voidRound(roundIds[roundSeed % roundIds.length]) {} catch {}
    }

    function reveal(uint256 entrySeed) external {
        if (entryIds.length == 0) return;
        uint256 entryId = entryIds[entrySeed % entryIds.length];
        try market.revealForecast(entryId, _probsOf[entryId], _saltOf[entryId]) {} catch {}
    }

    function markUnrevealed(uint256 entrySeed) external {
        if (entryIds.length == 0) return;
        try market.markUnrevealed(entryIds[entrySeed % entryIds.length]) {} catch {}
    }

    function claimRefund(uint256 walletSeed, uint256 entrySeed, bool byAnyone) external {
        if (entryIds.length == 0) return;
        _claimRefund(entryIds[entrySeed % entryIds.length], vm.addr(_key(walletSeed % WALLETS)), byAnyone);
    }

    function claimPayout(uint256 entrySeed, bool byAnyone) external {
        if (entryIds.length == 0) return;
        _claimPayout(entryIds[entrySeed % entryIds.length], byAnyone);
    }

    /// Someone submits a signed payment straight to USDC: the money arrives and nothing is recorded.
    function intercept(uint256 walletSeed, uint256 value) external {
        if (_intercepted.length == 60) return;
        value = bound(value, 1, 50_000_000);
        Authorization memory auth = _authorize(_key(walletSeed % WALLETS), value, uint64(block.timestamp + 1 days));
        usdc.transferWithAuthorization(
            auth.from, address(market), value, auth.validAfter, auth.validBefore, auth.nonce, auth.signature
        );
        _intercepted.push(Intercepted({auth: auth, value: value, returned: false}));
        interceptedHeld += value;
    }

    /// The organizer returns an intercepted payment, sometimes a second time or with another amount.
    function giveBack(uint256 seed, bool anotherAmount) external {
        if (_intercepted.length == 0) return;
        _giveBack(seed % _intercepted.length, anotherAmount);
    }

    function pass(uint256 time) external {
        skip(bound(time, 1, 3 hours));
    }

    /// Ends every round and claims everything that can be claimed.
    function finish() external {
        skip(31 days);
        for (uint256 i = 0; i < roundIds.length; ++i) {
            // Odd rounds are settled when the prices allow it; the rest, and those that fail, are voided.
            if (i % 2 == 1) this.settle(i, i);
            try market.voidRound(roundIds[i]) {} catch {}
        }
        // Every second entry is revealed where that is possible; the others end unrevealed.
        for (uint256 i = 0; i < entryIds.length; i += 2) {
            this.reveal(i);
        }
        for (uint256 i = 0; i < _intercepted.length; ++i) {
            _giveBack(i, false);
        }
        skip(2 hours);
        for (uint256 i = 0; i < entryIds.length; ++i) {
            for (uint256 w = 0; w < WALLETS; ++w) {
                _claimRefund(entryIds[i], vm.addr(_key(w)), w % 2 == 0);
            }
            _claimPayout(entryIds[i], i % 2 == 0);
        }
    }

    // ---------------------------------------------------------------- Helpers

    /// @dev The market may refuse a commit or a purchase only for a reason the handler can cause.
    /// Any other refusal is a defect and stops the run.
    function _expect(bytes memory reason, bytes4 first, bytes4 second, bytes4 third) internal pure {
        bytes4 selector = bytes4(reason);
        bool known =
            reason.length == 4 && (selector == first || selector == second || (third != 0 && selector == third));
        assertTrue(known, "the market refused a valid commit or purchase");
    }

    function _giveBack(uint256 index, bool anotherAmount) internal {
        Intercepted storage item = _intercepted[index];
        address signer = item.auth.from;
        uint256 value = anotherAmount ? item.value + 1 : item.value;
        uint256 before = usdc.balanceOf(signer);
        vm.prank(organizer);
        try market.returnIntercepted(value, item.auth) {}
        catch {
            assertTrue(item.returned || anotherAmount, "a valid return failed");
            return;
        }
        assertFalse(item.returned, "a payment was returned twice");
        assertFalse(anotherAmount, "a return of another amount went through");
        assertEq(usdc.balanceOf(signer) - before, item.value);
        item.returned = true;
        interceptedHeld -= item.value;
        ++returnsMade;
    }

    function _claimRefund(uint256 entryId, address buyer, bool byAnyone) internal {
        uint256 before = usdc.balanceOf(buyer);
        (bool ready, uint256 expected) = market.claimableRefund(entryId, buyer);
        if (byAnyone) {
            try market.claimRefundFor(entryId, buyer) {}
            catch {
                assertFalse(ready, "a ready refund failed");
                return;
            }
        } else {
            vm.prank(buyer);
            try market.claimRefund(entryId) {}
            catch {
                assertFalse(ready, "a ready refund failed");
                return;
            }
        }
        assertTrue(ready, "a refund was paid that was not ready");
        assertEq(usdc.balanceOf(buyer) - before, expected, "refund differs from the view");
        paidOut[entryId] += expected;
    }

    function _claimPayout(uint256 entryId, bool byAnyone) internal {
        address seller = market.getEntry(entryId).seller;
        uint256 before = usdc.balanceOf(seller);
        (bool ready, uint256 expected) = market.claimablePayout(entryId);
        try this.callPayout(entryId, byAnyone ? address(0) : seller) {}
        catch {
            assertFalse(ready, "a ready payout failed");
            return;
        }
        assertTrue(ready, "a payout was made that was not ready");
        assertEq(usdc.balanceOf(seller) - before, expected, "payout differs from the view");
        paidOut[entryId] += expected;
    }

    /// @dev Lets `_claimPayout` use one `try` for both ways to claim.
    function callPayout(uint256 entryId, address seller) external {
        if (seller == address(0)) {
            market.claimPayoutFor(entryId);
        } else {
            vm.prank(seller);
            market.claimPayout(entryId);
        }
    }

    function _key(uint256 index) internal pure returns (uint256) {
        return 0xA11CE + index;
    }

    function _prices(uint256 count, uint64 publishTime, uint256 seed)
        internal
        pure
        returns (IPriceSource.Price[] memory prices)
    {
        prices = new IPriceSource.Price[](count);
        for (uint256 i = 0; i < count; ++i) {
            // A few distinct values, so that ties happen.
            int64 value = int64(uint64(1 + uint256(keccak256(abi.encode(seed, i))) % 4));
            prices[i] = IPriceSource.Price({price: value, expo: -8, publishTime: publishTime});
        }
    }

    /// @dev An authorization with a nonce nobody used before, as a buyer's client makes it.
    function _authorize(uint256 key, uint256 value, uint64 validBefore) internal returns (Authorization memory) {
        return _sign(key, value, validBefore, bytes32(++_nonce));
    }

    function _sign(uint256 key, uint256 value, uint64 validBefore, bytes32 nonce)
        internal
        view
        returns (Authorization memory)
    {
        address from = vm.addr(key);
        bytes32 structHash = keccak256(
            abi.encode(TRANSFER_TYPEHASH, from, address(market), value, uint256(0), uint256(validBefore), nonce)
        );
        bytes32 digest = keccak256(abi.encodePacked(hex"1901", usdc.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return Authorization({
            from: from, validAfter: 0, validBefore: validBefore, nonce: nonce, signature: abi.encodePacked(r, s, v)
        });
    }
}

/// @dev Whatever the participants do and in whatever order, the market holds exactly what it owes,
/// no entry pays out more than was put into it, and in the end every entry pays out all of it.
/// Money that arrived outside the market's functions stays apart from the escrow until it is returned.
contract YouKnowMarketInvariantTest is Test {
    YouKnowMarket internal market;
    MockUSDC internal usdc;
    MarketHandler internal handler;

    function setUp() public {
        vm.warp(1_800_000_000);
        address organizer = makeAddr("organizer");
        address relayer = makeAddr("relayer");
        usdc = new MockUSDC();
        MockPriceSource source = new MockPriceSource();
        vm.prank(organizer);
        market = new YouKnowMarket(address(usdc), address(source), relayer);
        handler = new MarketHandler(market, usdc, source, organizer, relayer);

        bytes4[] memory actions = new bytes4[](12);
        actions[0] = MarketHandler.openRound.selector;
        actions[1] = MarketHandler.commit.selector;
        actions[2] = MarketHandler.buy.selector;
        actions[3] = MarketHandler.settle.selector;
        actions[4] = MarketHandler.voidRound.selector;
        actions[5] = MarketHandler.reveal.selector;
        actions[6] = MarketHandler.markUnrevealed.selector;
        actions[7] = MarketHandler.claimRefund.selector;
        actions[8] = MarketHandler.claimPayout.selector;
        actions[9] = MarketHandler.pass.selector;
        actions[10] = MarketHandler.intercept.selector;
        actions[11] = MarketHandler.giveBack.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: actions}));
        targetContract(address(handler));
    }

    function invariant_EscrowEqualsBalanceAndNoEntryOverpays() public view {
        assertEq(
            usdc.balanceOf(address(market)),
            market.escrowed() + handler.interceptedHeld(),
            "the balance differs from the escrow plus the intercepted money"
        );
        uint256 entries = handler.entryTotal();
        for (uint256 i = 0; i < entries; ++i) {
            uint256 entryId = handler.entryIds(i);
            assertLe(handler.paidOut(entryId), handler.paidIn(entryId), "an entry paid out more than it holds");
        }
    }

    function afterInvariant() public {
        handler.finish();
        uint256 entries = handler.entryTotal();
        for (uint256 i = 0; i < entries; ++i) {
            uint256 entryId = handler.entryIds(i);
            assertEq(handler.paidOut(entryId), handler.paidIn(entryId), "an entry kept or lost money");
        }
        assertEq(market.escrowed(), 0);
        assertEq(usdc.balanceOf(address(market)), 0);
    }

    /// The handler ignores calls the market rejects, so this checks that it can use both ways to pay.
    function test_Handler_BothWaysToPayWork() public {
        handler.openRound(1, false, 1 hours, 1 hours);
        handler.commit(0, 0, 1_000_000, 2, true, false);
        handler.commit(1, 0, 1_000_000, 2, false, false);
        handler.buy(2, 0, true);
        handler.buy(3, 0, false);
        handler.buy(2, 1, false);
        handler.buy(3, 1, true);
        assertEq(handler.signedCommits(), 1);
        assertEq(handler.directCommits(), 1);
        assertEq(handler.signedBuys(), 2);
        assertEq(handler.directBuys(), 2);

        // A second intercepted payment stays in the market, so only the market's own record of the
        // first return stops a repeat of it.
        handler.intercept(4, 7_000_000);
        handler.intercept(4, 7_000_000);
        handler.giveBack(0, true);
        handler.giveBack(0, false);
        handler.giveBack(0, false);
        assertEq(handler.returnsMade(), 1);
        assertEq(handler.interceptedHeld(), 7_000_000);
    }
}
