// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";
import {IYouKnowMarketTypes} from "../src/interfaces/IYouKnowMarketTypes.sol";
import {IERC3009} from "../src/interfaces/IERC3009.sol";
import {IPriceSource} from "../src/interfaces/IPriceSource.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";
import {MockPriceSource} from "./mocks/MockPriceSource.sol";
import {
    MockSmartWallet,
    MockWideAnswerWallet,
    MockRawAnswerWallet,
    MockSessionWallet
} from "./mocks/MockSmartWallet.sol";

interface ICancelAuthorization {
    function cancelAuthorization(address authorizer, bytes32 nonce, bytes memory signature) external;
}

/// @dev Signed payments (x402) and the return of intercepted payments: docs/specs/contract.md, section 9.
/// The same tests run against the test token and, on a fork, against the real USDC.
abstract contract SignedPaymentsBase is Test, IYouKnowMarketTypes {
    YouKnowMarket internal market;
    MockPriceSource internal source;
    address internal usdc;

    address internal organizer = makeAddr("organizer");
    address internal relayer = makeAddr("relayer");
    address internal stranger = makeAddr("stranger");

    uint256 internal sellerKey = 0xA11CE;
    uint256 internal buyerKey = 0xB0B;
    uint256 internal otherKey = 0xC0FFEE;
    address internal seller = vm.addr(sellerKey);
    address internal buyer = vm.addr(buyerKey);
    address internal other = vm.addr(otherKey);

    bytes32 internal constant ASSET = keccak256("ETH/USD");
    bytes32 internal constant SALT = keccak256("salt");
    bytes32 internal constant NONCE = keccak256("nonce");

    uint64 internal constant DURATION = 55 minutes;
    uint64 internal constant REVEAL_WINDOW = 1 hours;
    uint64 internal constant VOID_DELAY = 6 hours;
    uint256 internal constant PRICE = 10_000_000;
    uint256 internal constant PER_COPY = 16_000_000;
    int64 internal constant P0 = 2_000e8;

    bytes32 internal constant TRANSFER_TYPEHASH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );
    bytes32 internal constant CANCEL_TYPEHASH = keccak256("CancelAuthorization(address authorizer,bytes32 nonce)");

    uint64 internal start;
    uint64 internal end;
    uint256 internal roundId;

    /// @dev Sets `usdc` and returns false when the suite cannot run.
    function _setUpToken() internal virtual returns (bool);

    /// @dev Gives `who` a USDC balance.
    function _fund(address who, uint256 amount) internal virtual;

    function setUp() public {
        if (!_setUpToken()) return;
        source = new MockPriceSource();
        vm.prank(organizer);
        market = new YouKnowMarket(usdc, address(source), relayer);

        _fund(seller, 1_000_000_000);
        _fund(buyer, 1_000_000_000);
        _fund(other, 1_000_000_000);

        start = uint64(block.timestamp) + 10 minutes;
        end = start + DURATION;
        bytes32[] memory assets = new bytes32[](1);
        assets[0] = ASSET;
        vm.prank(organizer);
        roundId = market.openRound(start, DURATION, assets, bytes32(0), REVEAL_WINDOW, VOID_DELAY);
    }

    // ------------------------------------------------------------ Helpers

    function _balance(address who) internal view returns (uint256) {
        return IERC20(usdc).balanceOf(who);
    }

    function _probs() internal pure returns (uint16[] memory probs) {
        probs = new uint16[](1);
        probs[0] = 8_000;
    }

    function _hash(address who) internal view returns (bytes32) {
        return market.commitHashOf(roundId, who, _probs(), SALT);
    }

    function _sign(uint256 key, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked(hex"1901", IERC3009(usdc).DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    /// An authorization of `from` to pay `value` to `to`, signed with `key`.
    function _authTo(uint256 key, address from, address to, uint256 value, uint256 validBefore, bytes32 nonce)
        internal
        view
        returns (Authorization memory)
    {
        bytes32 structHash = keccak256(abi.encode(TRANSFER_TYPEHASH, from, to, value, uint256(0), validBefore, nonce));
        return Authorization({
            from: from, validAfter: 0, validBefore: validBefore, nonce: nonce, signature: _sign(key, structHash)
        });
    }

    /// The usual case: `key` pays `value` to the market, valid until the round starts.
    function _auth(uint256 key, uint256 value, bytes32 nonce) internal view returns (Authorization memory) {
        return _authTo(key, vm.addr(key), address(market), value, start, nonce);
    }

    function _signedCommit(uint256 key, uint256 copies, bytes32 nonce) internal returns (uint256 entryId) {
        Authorization memory auth = _auth(key, PER_COPY * copies, nonce);
        bytes32 hash = _hash(vm.addr(key));
        vm.prank(relayer);
        entryId = market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY * copies, auth);
    }

    function _signedBuy(uint256 key, uint256 entryId, bytes32 nonce) internal {
        Authorization memory auth = _auth(key, PRICE, nonce);
        vm.prank(relayer);
        market.buyForecastWithAuthorization(entryId, auth);
    }

    function _approve(address who) internal {
        vm.prank(who);
        IERC20(usdc).approve(address(market), type(uint256).max);
    }

    /// Submits an authorization straight to USDC, as someone who saw it in the mempool could.
    function _intercept(Authorization memory auth, uint256 value) internal {
        vm.prank(stranger);
        IERC3009(usdc)
            .transferWithAuthorization(
                auth.from, address(market), value, auth.validAfter, auth.validBefore, auth.nonce, auth.signature
            );
    }

    function _settle(bool up) internal {
        IPriceSource.Price[] memory prices = new IPriceSource.Price[](1);
        prices[0] = IPriceSource.Price({price: P0, expo: -8, publishTime: start});
        source.setPrices(start, prices);
        prices[0] = IPriceSource.Price({price: up ? P0 + 1 : P0 - 1, expo: -8, publishTime: end});
        source.setPrices(end, prices);
        vm.warp(end);
        market.settleRound(roundId, new bytes[](0), new bytes[](0));
    }

    // -------------------------------------------------------- Signed paths

    /// The seller needs neither ETH nor an allowance: the relayer submits the signed payment.
    function test_SignedCommit_RecordsTheSigner() public {
        Authorization memory auth = _auth(sellerKey, PER_COPY * 2, NONCE);
        uint256 before = _balance(seller);

        bytes32 hash = _hash(seller);

        vm.expectEmit(address(market));
        emit ForecastCommitted(roundId, 1, seller, hash, PRICE, PER_COPY * 2, 2);
        vm.prank(relayer);
        uint256 entryId = market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY * 2, auth);

        Entry memory entry = market.getEntry(entryId);
        assertEq(entry.seller, seller, "the signer is the seller, not the relayer");
        assertEq(market.entryIdOf(roundId, seller), entryId);
        assertEq(market.entryIdOf(roundId, relayer), 0);
        assertEq(_balance(seller), before - PER_COPY * 2);
        assertEq(market.escrowed(), PER_COPY * 2);
        assertEq(_balance(address(market)), PER_COPY * 2);
        assertTrue(market.accounted(seller, NONCE));
    }

    function test_SignedBuy_RecordsTheSigner() public {
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        uint256 before = _balance(buyer);

        vm.expectEmit(address(market));
        emit ForecastBought(roundId, entryId, buyer, PRICE, 1);
        vm.prank(relayer);
        market.buyForecastWithAuthorization(entryId, auth);

        assertEq(uint8(market.purchaseOf(entryId, buyer)), uint8(PurchaseStatus.Bought));
        assertEq(uint8(market.purchaseOf(entryId, relayer)), uint8(PurchaseStatus.None));
        assertEq(_balance(buyer), before - PRICE);
        assertEq(market.escrowed(), PER_COPY + PRICE);
        assertTrue(market.accounted(buyer, NONCE));
    }

    function test_Signed_OnlyTheRelayer() public {
        Authorization memory auth = _auth(sellerKey, PER_COPY, NONCE);
        bytes32 hash = _hash(seller);
        vm.prank(seller);
        vm.expectRevert(NotRelayer.selector);
        market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY, auth);

        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        auth = _auth(buyerKey, PRICE, NONCE);
        vm.prank(buyer);
        vm.expectRevert(NotRelayer.selector);
        market.buyForecastWithAuthorization(entryId, auth);
    }

    /// An authorization must expire by the round start.
    function test_Signed_RejectsAuthorizationOutlivingTheStart() public {
        bytes32 hash = _hash(seller);
        Authorization memory auth = _authTo(sellerKey, seller, address(market), PER_COPY, uint256(start) + 1, NONCE);
        vm.prank(relayer);
        vm.expectRevert(AuthorizationTooLong.selector);
        market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY, auth);

        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        auth = _authTo(buyerKey, buyer, address(market), PRICE, uint256(start) + 1, NONCE);
        vm.prank(relayer);
        vm.expectRevert(AuthorizationTooLong.selector);
        market.buyForecastWithAuthorization(entryId, auth);
        assertEq(market.getEntry(entryId).sold, 0);
    }

    /// A signed call after the start reverts, and the money stays with the signer.
    function test_Signed_RejectedAfterTheStart() public {
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        Authorization memory buyAuth = _auth(buyerKey, PRICE, NONCE);
        Authorization memory commitAuth = _auth(otherKey, PER_COPY, NONCE);
        bytes32 hash = _hash(other);
        uint256 buyerBefore = _balance(buyer);
        uint256 otherBefore = _balance(other);

        vm.warp(start);
        vm.startPrank(relayer);
        vm.expectRevert(RoundStarted.selector);
        market.buyForecastWithAuthorization(entryId, buyAuth);
        vm.expectRevert(RoundStarted.selector);
        market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY, commitAuth);
        vm.stopPrank();

        assertEq(_balance(buyer), buyerBefore);
        assertEq(_balance(other), otherBefore);
        assertFalse(market.accounted(buyer, NONCE));
    }

    /// USDC rejects what the participant did not sign: another signer, amount or payee.
    function test_Signed_RejectsWhatWasNotSigned() public {
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        vm.startPrank(relayer);

        // Signed by somebody else in the buyer's name.
        Authorization memory auth = _authTo(otherKey, buyer, address(market), PRICE, start, NONCE);
        vm.expectRevert();
        market.buyForecastWithAuthorization(entryId, auth);

        // Signed for another amount: the market asks USDC for the price, whatever the signer wrote.
        auth = _authTo(buyerKey, buyer, address(market), PRICE - 1, start, NONCE);
        vm.expectRevert();
        market.buyForecastWithAuthorization(entryId, auth);

        // Signed for another payee: the market asks USDC to pay the market.
        auth = _authTo(buyerKey, buyer, relayer, PRICE, start, NONCE);
        vm.expectRevert();
        market.buyForecastWithAuthorization(entryId, auth);

        vm.stopPrank();
        assertEq(market.getEntry(entryId).sold, 0);
        assertEq(market.escrowed(), PER_COPY);
    }

    function test_Signed_RejectsExpiredNotYetValidAndRepeated() public {
        uint256 entryId = _signedCommit(sellerKey, 2, NONCE);

        // Not valid yet.
        bytes32 structHash = keccak256(
            abi.encode(TRANSFER_TYPEHASH, buyer, address(market), PRICE, block.timestamp + 60, uint256(start), NONCE)
        );
        Authorization memory auth = Authorization({
            from: buyer,
            validAfter: block.timestamp + 60,
            validBefore: start,
            nonce: NONCE,
            signature: _sign(buyerKey, structHash)
        });
        vm.prank(relayer);
        vm.expectRevert();
        market.buyForecastWithAuthorization(entryId, auth);

        // Expired.
        auth = _authTo(buyerKey, buyer, address(market), PRICE, block.timestamp + 30, NONCE);
        vm.warp(block.timestamp + 30);
        vm.prank(relayer);
        vm.expectRevert();
        market.buyForecastWithAuthorization(entryId, auth);

        // Repeated: the second use of the same authorization buys nothing.
        _signedBuy(buyerKey, entryId, NONCE);
        auth = _auth(buyerKey, PRICE, NONCE);
        vm.prank(relayer);
        vm.expectRevert(AlreadyBought.selector);
        market.buyForecastWithAuthorization(entryId, auth);

        // The same nonce cannot pay for a commit either: USDC has seen it.
        auth = _auth(buyerKey, PER_COPY, NONCE);
        bytes32 hash = _hash(buyer);
        vm.prank(relayer);
        vm.expectRevert();
        market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY, auth);
        assertEq(market.escrowed(), PER_COPY * 2 + PRICE);
    }

    /// Both payment paths share the same rules: one entry, one copy, one copy limit.
    function test_Signed_SharesRulesWithTheDirectPath() public {
        _approve(seller);
        _approve(buyer);
        _approve(other);
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);

        bytes32 hash = _hash(seller);
        vm.prank(seller);
        vm.expectRevert(AlreadyCommitted.selector);
        market.commitForecast(roundId, hash, PRICE, PER_COPY);

        vm.prank(buyer);
        market.buyForecast(entryId);
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        vm.prank(relayer);
        vm.expectRevert(AlreadyBought.selector);
        market.buyForecastWithAuthorization(entryId, auth);

        auth = _auth(otherKey, PRICE, NONCE);
        vm.prank(relayer);
        vm.expectRevert(SoldOut.selector);
        market.buyForecastWithAuthorization(entryId, auth);
    }

    /// Both paths in one round balance to zero after reveal, after the deadline and after a void.
    function test_Signed_BothPathsBalanceToZero() public {
        for (uint256 ending = 0; ending < 3; ++ending) {
            uint256 snapshot = vm.snapshotState();
            _approve(other);

            uint256 signedEntry = _signedCommit(sellerKey, 2, NONCE);
            bytes32 directHash = _hash(other);
            vm.prank(other);
            uint256 directEntry = market.commitForecast(roundId, directHash, PRICE, PER_COPY * 2);

            _signedBuy(buyerKey, signedEntry, keccak256("buy 1"));
            _signedBuy(buyerKey, directEntry, keccak256("buy 2"));
            vm.prank(other);
            market.buyForecast(signedEntry);

            uint256 total = _balance(seller) + _balance(buyer) + _balance(other) + _balance(address(market));

            if (ending == 2) {
                vm.warp(uint256(end) + VOID_DELAY);
                market.voidRound(roundId);
            } else {
                _settle(false);
                if (ending == 0) {
                    market.revealForecast(signedEntry, _probs(), SALT);
                    market.revealForecast(directEntry, _probs(), SALT);
                } else {
                    vm.warp(market.revealDeadline(roundId));
                }
            }

            market.claimRefundFor(signedEntry, buyer);
            market.claimRefundFor(signedEntry, other);
            market.claimRefundFor(directEntry, buyer);
            market.claimPayoutFor(signedEntry);
            market.claimPayoutFor(directEntry);

            assertEq(market.escrowed(), 0);
            assertEq(_balance(address(market)), 0);
            assertEq(_balance(seller) + _balance(buyer) + _balance(other), total, "nothing is created or lost");
            vm.revertToState(snapshot);
        }
    }

    /// A smart wallet (EIP-1271) buys a copy and gets its refund.
    function test_Signed_SmartWalletBuys() public {
        MockSmartWallet wallet = new MockSmartWallet(other);
        _fund(address(wallet), PRICE);
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);

        Authorization memory auth = _authTo(otherKey, address(wallet), address(market), PRICE, start, NONCE);
        vm.prank(relayer);
        market.buyForecastWithAuthorization(entryId, auth);
        assertEq(uint8(market.purchaseOf(entryId, address(wallet))), uint8(PurchaseStatus.Bought));
        assertEq(_balance(address(wallet)), 0);

        _settle(false);
        market.revealForecast(entryId, _probs(), SALT);
        market.claimRefundFor(entryId, address(wallet));
        assertEq(_balance(address(wallet)), PRICE + 15_040_000);
    }

    // ------------------------------------------------- Intercepted payments

    /// Someone submits the authorization to USDC directly: the money arrives, nothing is recorded,
    /// the relayer's call fails, and the organizer returns the money to the signer.
    function test_Return_GivesAnInterceptedPaymentBack() public {
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        uint256 before = _balance(buyer);

        _intercept(auth, PRICE);
        assertEq(_balance(buyer), before - PRICE);
        assertEq(_balance(address(market)) - market.escrowed(), PRICE, "the payment is above the escrow");

        vm.prank(relayer);
        vm.expectRevert();
        market.buyForecastWithAuthorization(entryId, auth);
        assertEq(uint8(market.purchaseOf(entryId, buyer)), uint8(PurchaseStatus.None));

        vm.expectEmit(address(market));
        emit InterceptedReturned(buyer, NONCE, PRICE);
        vm.prank(organizer);
        market.returnIntercepted(PRICE, auth);

        assertEq(_balance(buyer), before);
        assertEq(_balance(address(market)), market.escrowed());
        assertTrue(market.accounted(buyer, NONCE));
    }

    /// The same authorization cannot be returned twice, even when another intercepted payment
    /// of the same amount is on the contract.
    function test_Return_OnlyOncePerAuthorization() public {
        Authorization memory first = _auth(buyerKey, PRICE, NONCE);
        Authorization memory second = _auth(otherKey, PRICE, NONCE);
        _intercept(first, PRICE);
        _intercept(second, PRICE);

        vm.startPrank(organizer);
        market.returnIntercepted(PRICE, first);
        vm.expectRevert(AlreadyAccounted.selector);
        market.returnIntercepted(PRICE, first);
        vm.stopPrank();

        assertEq(_balance(address(market)), PRICE, "the other payment is untouched");
        vm.prank(organizer);
        market.returnIntercepted(PRICE, second);
        assertEq(_balance(address(market)), 0);
    }

    function test_Return_OnlyTheOrganizer() public {
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        _intercept(auth, PRICE);
        vm.prank(relayer);
        vm.expectRevert(NotOrganizer.selector);
        market.returnIntercepted(PRICE, auth);
        vm.prank(buyer);
        vm.expectRevert(NotOrganizer.selector);
        market.returnIntercepted(PRICE, auth);
    }

    /// An authorization already used by a commit or a purchase cannot be returned.
    function test_Return_RejectsAccountedAuthorizations() public {
        _fund(address(market), PER_COPY + PRICE); // a surplus someone could try to take
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        _signedBuy(buyerKey, entryId, NONCE);

        Authorization memory commitAuth = _auth(sellerKey, PER_COPY, NONCE);
        Authorization memory buyAuth = _auth(buyerKey, PRICE, NONCE);
        vm.startPrank(organizer);
        vm.expectRevert(AlreadyAccounted.selector);
        market.returnIntercepted(PER_COPY, commitAuth);
        vm.expectRevert(AlreadyAccounted.selector);
        market.returnIntercepted(PRICE, buyAuth);
        vm.stopPrank();
    }

    function test_Return_RejectsUnusedAuthorization() public {
        _fund(address(market), PRICE);
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        vm.prank(organizer);
        vm.expectRevert(AuthorizationNotUsed.selector);
        market.returnIntercepted(PRICE, auth);
    }

    /// The signature must cover this signer, this contract, this amount, these times and this nonce.
    function test_Return_RejectsAnotherAmountOrSigner() public {
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        _intercept(auth, PRICE);
        _fund(address(market), PRICE * 10);

        vm.startPrank(organizer);
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE * 2, auth);

        auth.validBefore += 1;
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE, auth);
        auth.validBefore -= 1;

        vm.stopPrank();
        auth.signature = _auth(otherKey, PRICE, NONCE).signature;
        vm.startPrank(organizer);
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE, auth);

        auth.signature = hex"1234";
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE, auth);
        vm.stopPrank();
    }

    /// The start of the validity window is part of what was signed.
    function test_Return_ChecksTheSignedValidAfter() public {
        uint256 validAfter = block.timestamp - 1;
        bytes32 structHash =
            keccak256(abi.encode(TRANSFER_TYPEHASH, buyer, address(market), PRICE, validAfter, uint256(start), NONCE));
        Authorization memory auth = Authorization({
            from: buyer,
            validAfter: validAfter,
            validBefore: start,
            nonce: NONCE,
            signature: _sign(buyerKey, structHash)
        });
        _intercept(auth, PRICE);

        auth.validAfter = 0;
        vm.prank(organizer);
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE, auth);

        auth.validAfter = validAfter;
        uint256 before = _balance(buyer);
        vm.prank(organizer);
        market.returnIntercepted(PRICE, auth);
        assertEq(_balance(buyer), before + PRICE);
    }

    /// A smart wallet whose EIP-1271 answer is longer than one word pays through USDC,
    /// so the market must be able to return its intercepted payment too.
    function test_Return_ToAWalletWithAWideAnswer() public {
        MockWideAnswerWallet wallet = new MockWideAnswerWallet(other);
        _fund(address(wallet), PRICE);
        Authorization memory auth = _authTo(otherKey, address(wallet), address(market), PRICE, start, NONCE);
        _intercept(auth, PRICE);
        assertEq(_balance(address(wallet)), 0);

        vm.prank(organizer);
        market.returnIntercepted(PRICE, auth);
        assertEq(_balance(address(wallet)), PRICE);
    }

    /// Known limit (specification, section 11): a wallet that no longer accepts its signature cannot get
    /// an intercepted payment back. A session that ends when the authorization expires is such a case:
    /// the return works while the session lasts and fails after it, while a plain key is returned at any time.
    function test_Return_NeedsASignatureTheWalletStillAccepts() public {
        MockSessionWallet early = new MockSessionWallet(other, start);
        MockSessionWallet late = new MockSessionWallet(other, start);
        _fund(address(early), PRICE);
        _fund(address(late), PRICE);
        Authorization memory earlyAuth = _authTo(otherKey, address(early), address(market), PRICE, start, NONCE);
        Authorization memory lateAuth = _authTo(otherKey, address(late), address(market), PRICE, start, NONCE);
        Authorization memory keyAuth = _auth(buyerKey, PRICE, NONCE);
        _intercept(earlyAuth, PRICE);
        _intercept(lateAuth, PRICE);
        _intercept(keyAuth, PRICE);

        // Returned before the session ends.
        vm.prank(organizer);
        market.returnIntercepted(PRICE, earlyAuth);
        assertEq(_balance(address(early)), PRICE);

        // After `validBefore`, when the worker looks for intercepted payments, the session is over.
        vm.warp(uint256(start) + 1);
        vm.prank(organizer);
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE, lateAuth);
        assertEq(_balance(address(late)), 0);

        uint256 before = _balance(buyer);
        vm.prank(organizer);
        market.returnIntercepted(PRICE, keyAuth);
        assertEq(_balance(buyer), before + PRICE);
    }

    /// An EIP-1271 answer shorter than a word, or with anything after the magic value inside the word,
    /// is not a valid signature, and neither is the magic value sent as the data of a revert.
    /// USDC rejects such answers too, so these payments never arrive; the token is made to report
    /// the nonce as used to reach the check.
    function test_Return_RejectsMalformedWalletAnswers() public {
        bytes32 magic = bytes32(IERC1271.isValidSignature.selector);
        address[4] memory wallets = [
            address(new MockRawAnswerWallet(abi.encodePacked(bytes4(magic)), false)),
            address(new MockRawAnswerWallet(abi.encodePacked(magic | bytes32(uint256(1))), false)),
            address(new MockRawAnswerWallet("", false)),
            address(new MockRawAnswerWallet(abi.encodePacked(magic), true))
        ];
        _fund(address(market), PRICE);

        for (uint256 i = 0; i < wallets.length; ++i) {
            Authorization memory auth = _authTo(otherKey, wallets[i], address(market), PRICE, start, NONCE);
            vm.mockCall(usdc, abi.encodeCall(IERC3009.authorizationState, (wallets[i], NONCE)), abi.encode(true));
            vm.prank(organizer);
            vm.expectRevert(BadSignature.selector);
            market.returnIntercepted(PRICE, auth);
        }
    }

    /// Checks run in the order of the specification: the relayer, then the commit or the purchase,
    /// then the lifetime of the authorization.
    function test_Order_SignedChecks() public {
        uint256 entryId = _signedCommit(sellerKey, 2, NONCE);
        _signedBuy(buyerKey, entryId, NONCE);

        // Too long for the round, and from someone who already committed or bought.
        Authorization memory tooLongCommit =
            _authTo(sellerKey, seller, address(market), PER_COPY, uint256(start) + 1, SALT);
        Authorization memory tooLongBuy = _authTo(buyerKey, buyer, address(market), PRICE, uint256(start) + 1, SALT);
        bytes32 hash = _hash(seller);

        vm.startPrank(stranger);
        vm.expectRevert(NotRelayer.selector);
        market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY, tooLongCommit);
        vm.expectRevert(NotRelayer.selector);
        market.buyForecastWithAuthorization(entryId, tooLongBuy);
        vm.stopPrank();

        vm.startPrank(relayer);
        vm.expectRevert(AlreadyCommitted.selector);
        market.commitForecastWithAuthorization(roundId, hash, PRICE, PER_COPY, tooLongCommit);
        vm.expectRevert(AlreadyBought.selector);
        market.buyForecastWithAuthorization(entryId, tooLongBuy);
        vm.stopPrank();
    }

    /// A returned payment never touches market money: it is paid only from the balance above the escrow.
    function test_Return_NeverTouchesTheEscrow() public {
        uint256 entryId = _signedCommit(sellerKey, 1, NONCE);
        _signedBuy(otherKey, entryId, NONCE);

        // A cancelled authorization looks used to USDC, but no money came with it.
        Authorization memory auth = _auth(buyerKey, PRICE, NONCE);
        bytes memory cancelSignature = _sign(buyerKey, keccak256(abi.encode(CANCEL_TYPEHASH, buyer, NONCE)));
        ICancelAuthorization(usdc).cancelAuthorization(buyer, NONCE, cancelSignature);

        vm.prank(organizer);
        vm.expectRevert(NoSurplus.selector);
        market.returnIntercepted(PRICE, auth);

        // A surplus smaller than the amount is not enough either.
        _fund(address(market), PRICE - 1);
        vm.prank(organizer);
        vm.expectRevert(NoSurplus.selector);
        market.returnIntercepted(PRICE, auth);
        assertEq(market.escrowed(), PER_COPY + PRICE);
    }

    /// A smart wallet gets an intercepted payment returned.
    function test_Return_ToASmartWallet() public {
        MockSmartWallet wallet = new MockSmartWallet(other);
        _fund(address(wallet), PRICE);
        Authorization memory auth = _authTo(otherKey, address(wallet), address(market), PRICE, start, NONCE);
        _intercept(auth, PRICE);
        assertEq(_balance(address(wallet)), 0);

        vm.prank(organizer);
        market.returnIntercepted(PRICE, auth);
        assertEq(_balance(address(wallet)), PRICE);

        // A signature that the wallet does not accept is rejected.
        Authorization memory forged = _authTo(buyerKey, address(wallet), address(market), PRICE, start, SALT);
        bytes memory cancelSignature = _sign(otherKey, keccak256(abi.encode(CANCEL_TYPEHASH, address(wallet), SALT)));
        ICancelAuthorization(usdc).cancelAuthorization(address(wallet), SALT, cancelSignature);
        _fund(address(market), PRICE);
        vm.prank(organizer);
        vm.expectRevert(BadSignature.selector);
        market.returnIntercepted(PRICE, forged);
    }
}

/// @dev The suite against the test token.
contract SignedPaymentsTest is SignedPaymentsBase {
    function _setUpToken() internal override returns (bool) {
        vm.warp(1_800_000_000);
        usdc = address(new MockUSDC());
        return true;
    }

    function _fund(address who, uint256 amount) internal override {
        MockUSDC(usdc).mint(who, amount);
    }
}

/// @dev The same suite against the real USDC on a Base Sepolia fork: the test token does not repeat
/// every detail of it. Skipped unless BASE_SEPOLIA_RPC is set.
contract SignedPaymentsForkTest is SignedPaymentsBase {
    address internal constant BASE_SEPOLIA_USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    function _setUpToken() internal override returns (bool) {
        string memory rpc = vm.envOr("BASE_SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return false;
        }
        vm.createSelectFork(rpc);
        usdc = BASE_SEPOLIA_USDC;
        return true;
    }

    function _fund(address who, uint256 amount) internal override {
        deal(usdc, who, _balance(who) + amount);
    }
}
