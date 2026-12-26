// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {IYouKnowMarket} from "./interfaces/IYouKnowMarket.sol";
import {IERC3009} from "./interfaces/IERC3009.sol";
import {IPriceSource} from "./interfaces/IPriceSource.sol";
import {ForecastScore} from "./libraries/ForecastScore.sol";

/// @title YouKnowMarket
/// @notice Forecast market: sellers commit hidden price forecasts with collateral, buyers pay into escrow,
/// and after the round the contract scores each forecast against oracle prices and pays both sides.
/// @dev Rules: docs/specs/contract.md.
/// The contract has no proxy, no owner transfer and no way to change an address after deployment.
contract YouKnowMarket is IYouKnowMarket, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------ Constants

    /// @notice Largest basket. Outcomes of a round are stored as one bit per asset.
    uint256 public constant MAX_ASSETS = 16;

    /// @notice The price is a multiple of this many base units, so that the collateral of one copy is whole.
    uint256 public constant PRICE_STEP = 5;

    /// @notice Collateral of one copy is `price * COLLATERAL_NUM / COLLATERAL_DEN`: 1.6 of the price.
    uint256 public constant COLLATERAL_NUM = 16;
    uint256 public constant COLLATERAL_DEN = 10;

    /// @notice Longest lead time, duration, reveal window and void delay of a round.
    uint64 public constant MAX_SPAN = 30 days;

    /// @notice Shortest reveal window and void delay of a round.
    uint64 public constant MIN_WINDOW = 60;

    /// @notice A score of this value is 100% of the price.
    int256 public constant SCORE_SCALE = ForecastScore.SCALE;

    /// @notice Score of an entry that was not revealed in time: -160% of the price.
    int256 public constant UNREVEALED_SCORE = ForecastScore.UNREVEALED_SCORE;

    /// @notice Probabilities, in basis points, are clipped to this range before scoring.
    uint16 public constant MIN_PROBABILITY = ForecastScore.MIN_PROBABILITY;
    uint16 public constant MAX_PROBABILITY = ForecastScore.MAX_PROBABILITY;

    /// @notice First 8 bytes of the nonce of every signed commit. A nonce that starts with them pays
    /// for a commit only.
    bytes8 public constant COMMIT_NONCE_TAG = bytes8(keccak256("YouKnowMarket.commit"));

    /// @dev Type hash of USDC's EIP-3009 transfer authorization.
    bytes32 private constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    // ----------------------------------------------------------- Immutables

    /// @notice Payment token.
    address public immutable usdc;

    /// @notice Oracle adapter that settlement reads prices from.
    address public immutable priceSource;

    /// @notice The deployer. The only address that can open rounds.
    address public immutable organizer;

    /// @notice Server wallet that submits payments signed by participants.
    address public immutable relayer;

    // -------------------------------------------------------------- Storage

    /// @notice Number of rounds. Round ids start at 1.
    uint256 public roundCount;

    /// @notice Number of entries. Entry ids start at 1.
    uint256 public entryCount;

    /// @notice Total of unpaid deposits. USDC above it reached the market outside its functions.
    uint256 public escrowed;

    /// @notice The seller's entry in a round, or 0 if there is none.
    mapping(uint256 roundId => mapping(address seller => uint256 entryId)) public entryIdOf;

    /// @notice State of a buyer's copy of an entry.
    mapping(uint256 entryId => mapping(address buyer => PurchaseStatus)) public purchaseOf;

    /// @notice Whether a signed payment is already accounted for by a commit, a purchase or a return.
    mapping(address authorizer => mapping(bytes32 nonce => bool)) public accounted;

    mapping(uint256 roundId => Round) private _rounds;
    mapping(uint256 entryId => Entry) private _entries;

    // ---------------------------------------------------------- Constructor

    constructor(address usdc_, address priceSource_, address relayer_) {
        if (usdc_ == address(0) || priceSource_ == address(0) || relayer_ == address(0)) revert ZeroAddress();
        usdc = usdc_;
        priceSource = priceSource_;
        relayer = relayer_;
        organizer = msg.sender;
    }

    // --------------------------------------------------------------- Rounds

    /// @notice Opens a round. Organizer only. Commits and purchases are accepted until `start`.
    /// @param start First second of the round. Must be in the future.
    /// @param duration Length of the round in seconds.
    /// @param assets Price feed ids of the basket, 1 to `MAX_ASSETS`, without duplicates.
    /// @param benchmark Feed the assets are compared with; `bytes32(0)` is the US dollar.
    /// @param revealWindow Seconds after settlement during which forecasts can be revealed.
    /// @param voidDelay Seconds after the end after which an unsettled round can be voided.
    function openRound(
        uint64 start,
        uint64 duration,
        bytes32[] calldata assets,
        bytes32 benchmark,
        uint64 revealWindow,
        uint64 voidDelay
    ) external nonReentrant returns (uint256 roundId) {
        if (msg.sender != organizer) revert NotOrganizer();

        if (start <= block.timestamp || start - block.timestamp > MAX_SPAN) revert BadSchedule();
        if (duration == 0 || duration > MAX_SPAN) revert BadSchedule();
        if (!_validWindow(revealWindow) || !_validWindow(voidDelay)) revert BadSchedule();

        uint256 count = assets.length;
        if (count == 0 || count > MAX_ASSETS) revert BadBasket();
        for (uint256 i = 0; i < count; ++i) {
            bytes32 asset = assets[i];
            if (asset == bytes32(0)) revert BadBasket();
            for (uint256 j = 0; j < i; ++j) {
                if (assets[j] == asset) revert BadBasket();
            }
        }
        for (uint256 i = 0; i < count; ++i) {
            if (assets[i] == benchmark) revert BenchmarkInBasket();
        }

        roundId = ++roundCount;
        uint64 end = start + duration;

        Round storage round = _rounds[roundId];
        round.start = start;
        round.end = end;
        round.revealWindow = revealWindow;
        round.voidDelay = voidDelay;
        round.status = RoundStatus.Open;
        round.benchmark = benchmark;
        round.assets = assets;

        emit RoundOpened(roundId, start, end, assets, benchmark, revealWindow, voidDelay);
    }

    /// @notice Settles an ended round with oracle prices for its start and its end. Anyone can call.
    /// @dev The caller pays the oracle fee in ETH: `updateFee(startData) + updateFee(endData)`.
    /// The excess is returned. The price source accepts only the first price at or after each moment,
    /// so the caller cannot choose a convenient one.
    function settleRound(uint256 roundId, bytes[] calldata startData, bytes[] calldata endData)
        external
        payable
        nonReentrant
    {
        Round storage round = _rounds[roundId];
        if (round.status == RoundStatus.None) revert UnknownRound();
        if (round.status != RoundStatus.Open) revert RoundNotOpen();
        if (block.timestamp < round.end) revert RoundNotEnded();

        (int64[] memory startValues, int64[] memory endValues, uint256 fee) = _readPrices(round, startData, endData);

        uint16 outcomes = _higherMask(round.assets.length, startValues, endValues);
        // Casting is safe: a timestamp in seconds fits in 64 bits.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 settledAt = uint64(block.timestamp);
        round.status = RoundStatus.Settled;
        round.settledAt = settledAt;
        round.outcomes = outcomes;

        emit RoundSettled(roundId, outcomes, settledAt, settledAt + round.revealWindow, startValues, endValues);

        // State is final before the caller gets back what the oracle did not charge.
        if (msg.value > fee) {
            (bool sent,) = payable(msg.sender).call{value: msg.value - fee}("");
            if (!sent) revert EthRefundFailed();
        }
    }

    /// @notice Voids a round that nobody settled within the void delay. Anyone can call.
    /// Every participant then gets their own deposit back.
    function voidRound(uint256 roundId) external nonReentrant {
        Round storage round = _rounds[roundId];
        if (round.status == RoundStatus.None) revert UnknownRound();
        if (round.status != RoundStatus.Open) revert RoundNotOpen();
        if (block.timestamp < uint256(round.end) + round.voidDelay) revert VoidTooEarly();

        round.status = RoundStatus.Voided;
        emit RoundVoided(roundId);
    }

    // ----------------------------------------------- Commits and purchases

    /// @notice Commits a hidden forecast and deposits the collateral. Requires a USDC allowance of `collateral`.
    /// @dev The contract cannot check the length of a hidden forecast: a forecast whose length differs from
    /// the basket can be sold but never revealed, so clients must check it before committing.
    /// @param commitHash `commitHashOf(roundId, seller, probs, salt)` with a new random salt.
    /// @param price Most a buyer pays for one copy, in USDC base units. A multiple of `PRICE_STEP`.
    /// @param collateral Deposit that limits the copies to `collateral / (1.6 * price)`.
    function commitForecast(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)
        external
        nonReentrant
        returns (uint256 entryId)
    {
        entryId = _commit(msg.sender, roundId, commitHash, price, collateral);
        IERC20(usdc).safeTransferFrom(msg.sender, address(this), collateral);
    }

    /// @notice Buys one copy of an entry. Requires a USDC allowance of the entry's price.
    /// @dev The forecast itself is delivered off-chain after the round starts.
    function buyForecast(uint256 entryId) external nonReentrant {
        uint256 price = _buy(msg.sender, entryId);
        IERC20(usdc).safeTransferFrom(msg.sender, address(this), price);
    }

    /// @notice Same as `commitForecast`, paid with a USDC authorization signed by the seller.
    /// Relayer only. The seller is `auth.from`; the market sets the payee and the amount itself.
    /// @dev The authorization's nonce must be `commitNonceOf` of these arguments: the seller signs for this
    /// round, forecast, price and collateral, and the payment cannot pay for any other commit.
    /// The authorization must also expire by the round start, so that one the market rejected
    /// cannot be used after the round has started.
    function commitForecastWithAuthorization(
        uint256 roundId,
        bytes32 commitHash,
        uint256 price,
        uint256 collateral,
        Authorization calldata auth
    ) external nonReentrant returns (uint256 entryId) {
        if (msg.sender != relayer) revert NotRelayer();
        entryId = _commit(auth.from, roundId, commitHash, price, collateral);
        if (auth.nonce != commitNonceOf(roundId, commitHash, price, collateral)) revert NonceNotForThisCommit();
        _collect(auth, collateral, _rounds[roundId].start);
    }

    /// @notice Same as `buyForecast`, paid with a USDC authorization signed by the buyer.
    /// Relayer only. The buyer is `auth.from`; the market sets the payee and the amount itself.
    /// @dev The nonce is the client's own choice, except that it cannot start with `COMMIT_NONCE_TAG`:
    /// an authorization signed for a commit does not pay for a purchase.
    function buyForecastWithAuthorization(uint256 entryId, Authorization calldata auth) external nonReentrant {
        if (msg.sender != relayer) revert NotRelayer();
        uint256 price = _buy(auth.from, entryId);
        if (bytes8(auth.nonce) == COMMIT_NONCE_TAG) revert NonceReservedForCommits();
        _collect(auth, price, _rounds[_entries[entryId].roundId].start);
    }

    /// @notice Returns to the signer a payment that reached the market outside its functions.
    /// Organizer only.
    /// @dev Anyone who sees a signed authorization can submit it to USDC directly: the money arrives and
    /// no entry or purchase is recorded. USDC reports a cancelled authorization as used and does not
    /// store the amount, so before calling the organizer must find the USDC `AuthorizationUsed` event of
    /// this signer and nonce, followed directly by a `Transfer` from the signer to the market for exactly
    /// `value`. The payment comes only from the balance above `escrowed`.
    function returnIntercepted(uint256 value, Authorization calldata auth) external nonReentrant {
        if (msg.sender != organizer) revert NotOrganizer();
        if (accounted[auth.from][auth.nonce]) revert AlreadyAccounted();
        if (!IERC3009(usdc).authorizationState(auth.from, auth.nonce)) revert AuthorizationNotUsed();

        if (!_signedTransferToMarket(auth, value)) revert BadSignature();

        if (IERC20(usdc).balanceOf(address(this)) - escrowed < value) revert NoSurplus();

        accounted[auth.from][auth.nonce] = true;
        emit InterceptedReturned(auth.from, auth.nonce, value);
        IERC20(usdc).safeTransfer(auth.from, value);
    }

    // ---------------------------------------------------- Reveal and score

    /// @notice Reveals a forecast and stores its score. Anyone who knows the forecast can call,
    /// after settlement and before the reveal deadline.
    /// @param probs Probability that each asset ends higher, in basis points, in basket order.
    /// Values outside 20-80% are accepted and clipped for the score.
    function revealForecast(uint256 entryId, uint16[] calldata probs, bytes32 salt) external nonReentrant {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        uint256 roundId = entry.roundId;
        Round storage round = _rounds[roundId];
        if (round.status != RoundStatus.Settled) revert RoundNotSettled();
        if (entry.status != EntryStatus.Committed) revert AlreadyScored();
        if (block.timestamp >= _revealDeadline(round)) revert RevealWindowClosed();
        if (probs.length != round.assets.length) revert WrongForecastLength();

        address seller = entry.seller;
        if (keccak256(abi.encode(roundId, seller, probs, salt)) != entry.commitHash) revert HashMismatch();

        int256 forecastScore = ForecastScore.score(probs, round.outcomes);
        entry.status = EntryStatus.Revealed;
        // Casting is safe: a score is within -150.4% and +85.6% of `SCORE_SCALE`.
        // forge-lint: disable-next-line(unsafe-typecast)
        entry.score = int64(forecastScore);

        emit ForecastRevealed(roundId, entryId, seller, probs, salt, forecastScore);
    }

    /// @notice Gives the worst score to an entry that was not revealed in time. Anyone can call.
    function markUnrevealed(uint256 entryId) external nonReentrant {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        Round storage round = _rounds[entry.roundId];
        if (round.status != RoundStatus.Settled) revert RoundNotSettled();
        if (entry.status != EntryStatus.Committed) revert AlreadyScored();
        if (block.timestamp < _revealDeadline(round)) revert RevealWindowOpen();

        _markUnrevealed(entryId, entry);
    }

    // -------------------------------------------------------------- Payouts

    /// @notice Buyer claims the refund for their copy: the part of the price the seller did not earn,
    /// plus compensation from the collateral when the score is negative.
    function claimRefund(uint256 entryId) external nonReentrant {
        _claimRefund(entryId, msg.sender);
    }

    /// @notice Anyone triggers a buyer's refund. The money goes to the buyer.
    function claimRefundFor(uint256 entryId, address buyer) external nonReentrant {
        _claimRefund(entryId, buyer);
    }

    /// @notice Seller claims the earnings and the remaining collateral of an entry.
    function claimPayout(uint256 entryId) external nonReentrant {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        if (msg.sender != entry.seller) revert NotSeller();
        _claimPayout(entryId, entry);
    }

    /// @notice Anyone triggers a seller's payout. The money goes to the seller.
    function claimPayoutFor(uint256 entryId) external nonReentrant {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        _claimPayout(entryId, entry);
    }

    // ----------------------------------------------------------------- Read

    /// @notice A round with all its fields. An unknown id returns a struct with status `None`.
    function getRound(uint256 roundId) external view returns (Round memory) {
        return _rounds[roundId];
    }

    /// @notice An entry with all its fields. An unknown id returns a struct with status `None`.
    function getEntry(uint256 entryId) external view returns (Entry memory) {
        return _entries[entryId];
    }

    /// @notice Number of copies the entry's collateral covers.
    function maxCopies(uint256 entryId) external view returns (uint256) {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        return _maxCopies(entry.price, entry.collateral);
    }

    /// @notice Last moment before which a forecast of the round can be revealed.
    /// @return `settledAt + revealWindow` for a settled round and 0 otherwise.
    function revealDeadline(uint256 roundId) external view returns (uint64) {
        Round storage round = _rounds[roundId];
        if (round.status != RoundStatus.Settled) return 0;
        return _revealDeadline(round);
    }

    /// @notice What `claimRefund` would pay the buyer now.
    /// @return ready False when there is nothing to claim: no purchase, already claimed, or not claimable yet.
    /// @return amount The refund. After the reveal deadline it is the unrevealed amount,
    /// even before that score is recorded.
    function claimableRefund(uint256 entryId, address buyer) external view returns (bool ready, uint256 amount) {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        if (purchaseOf[entryId][buyer] != PurchaseStatus.Bought) return (false, 0);

        (Claim claim, int64 forecastScore) = _claimState(entry, false);
        if (claim == Claim.NotYet) return (false, 0);
        return (true, _refundAmount(entry.price, claim, forecastScore));
    }

    /// @notice What `claimPayout` would pay the seller now.
    /// @return ready False when there is nothing to claim: already claimed, or not claimable yet.
    /// @return amount The payout. After the reveal deadline it is the unrevealed amount,
    /// even before that score is recorded.
    function claimablePayout(uint256 entryId) external view returns (bool ready, uint256 amount) {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        if (entry.payoutClaimed) return (false, 0);

        (Claim claim, int64 forecastScore) = _claimState(entry, true);
        if (claim == Claim.NotYet) return (false, 0);
        return (true, _payoutAmount(entry, claim, forecastScore));
    }

    /// @notice Seller's share of one copy at a given score: positive is earned from the price,
    /// negative is lost from the collateral. Rounded down, so the buyer receives the remainder.
    function sellerShare(uint256 price, int256 score) external pure returns (int256) {
        if (price > type(uint128).max) revert BadPrice();
        if (score < type(int64).min || score > type(int64).max) revert BadScore();
        // Casting is safe: both values were checked against the target ranges above.
        // forge-lint: disable-next-line(unsafe-typecast)
        return ForecastScore.sellerShare(uint128(price), int64(score));
    }

    /// @notice Hash a seller commits for a forecast. The seller's address is part of it,
    /// so a copied hash cannot be revealed for another seller.
    function commitHashOf(uint256 roundId, address seller, uint16[] calldata probs, bytes32 salt)
        external
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(roundId, seller, probs, salt));
    }

    /// @notice Nonce that a USDC authorization must carry to pay for a commit by signature.
    /// It is `COMMIT_NONCE_TAG` followed by the first 24 bytes of the hash of this chain, this market and
    /// the whole order. The market takes it for this commit only and never for a purchase.
    /// @dev A seller whose authorization was used outside the market signs a new one for a forecast
    /// with a new salt, which gives a new commit hash and a new nonce.
    function commitNonceOf(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)
        public
        view
        returns (bytes32)
    {
        bytes32 order = keccak256(abi.encode(block.chainid, address(this), roundId, commitHash, price, collateral));
        return bytes32(COMMIT_NONCE_TAG) | (order >> 64);
    }

    // ------------------------------------------------------------- Internal

    /// @dev Records an entry for `seller` and counts its collateral into the escrow.
    /// The payment itself is taken by the calling function, by allowance or by signed authorization.
    function _commit(address seller, uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)
        internal
        returns (uint256 entryId)
    {
        _requireBeforeStart(roundId);
        if (entryIdOf[roundId][seller] != 0) revert AlreadyCommitted();
        if (commitHash == bytes32(0)) revert ZeroHash();
        uint256 copies = _copiesOffered(price, collateral);

        entryId = ++entryCount;
        entryIdOf[roundId][seller] = entryId;
        // Casting is safe: `_copiesOffered` checked the price and the collateral against the uint128
        // range, and round ids count up from 1 and cannot reach 2^64.
        // forge-lint: disable-next-item(unsafe-typecast)
        _entries[entryId] = Entry({
            seller: seller,
            roundId: uint64(roundId),
            status: EntryStatus.Committed,
            payoutClaimed: false,
            commitHash: commitHash,
            price: uint128(price),
            collateral: uint128(collateral),
            sold: 0,
            score: 0
        });
        escrowed += collateral;

        emit ForecastCommitted(roundId, entryId, seller, commitHash, price, collateral, copies);
    }

    /// @dev A round accepts commits and purchases only before its first second.
    function _requireBeforeStart(uint256 roundId) internal view {
        Round storage round = _rounds[roundId];
        if (round.status == RoundStatus.None) revert UnknownRound();
        if (block.timestamp >= round.start) revert RoundStarted();
    }

    /// @dev Checks an offer and returns how many copies its collateral covers.
    /// The price is above zero, a multiple of `PRICE_STEP` and fits in 128 bits;
    /// the collateral fits in 128 bits and covers at least one copy.
    function _copiesOffered(uint256 price, uint256 collateral) internal pure returns (uint256 copies) {
        bool priceFits = price != 0 && price <= type(uint128).max;
        if (!priceFits || price % PRICE_STEP != 0) revert BadPrice();
        if (collateral > type(uint128).max) revert BadCollateral();
        copies = _maxCopies(price, collateral);
        if (copies == 0) revert BadCollateral();
    }

    /// @dev Takes `value` from the signer with their USDC authorization and marks it as accounted.
    /// USDC itself rejects a wrong signature, amount or payee, a time outside the validity window
    /// and a repeated nonce; those errors pass through.
    function _collect(Authorization calldata auth, uint256 value, uint64 roundStart) internal {
        if (auth.validBefore > roundStart) revert AuthorizationTooLong();
        accounted[auth.from][auth.nonce] = true;
        IERC3009(usdc)
            .transferWithAuthorization(
                auth.from, address(this), value, auth.validAfter, auth.validBefore, auth.nonce, auth.signature
            );
    }

    /// @dev Whether `auth` is the signer's USDC authorization to pay exactly `value` to the market.
    /// The check follows USDC: the key of a signer without code must have signed the typed data,
    /// and a signer with code must answer through EIP-1271 with the magic value in the first word.
    function _signedTransferToMarket(Authorization calldata auth, uint256 value) internal view returns (bool) {
        bytes32 typedData = MessageHashUtils.toTypedDataHash(
            IERC3009(usdc).DOMAIN_SEPARATOR(),
            keccak256(
                abi.encode(
                    TRANSFER_WITH_AUTHORIZATION_TYPEHASH,
                    auth.from,
                    address(this),
                    value,
                    auth.validAfter,
                    auth.validBefore,
                    auth.nonce
                )
            )
        );

        if (auth.from.code.length != 0) {
            (bool answered, bytes memory answer) =
                auth.from.staticcall(abi.encodeCall(IERC1271.isValidSignature, (typedData, auth.signature)));
            if (!answered || answer.length < 32) return false;
            return bytes32(answer) == bytes32(IERC1271.isValidSignature.selector);
        }

        // A signature that cannot be recovered gives the zero address, which never signs.
        (address key,,) = ECDSA.tryRecoverCalldata(typedData, auth.signature);
        return key != address(0) && key == auth.from;
    }

    /// @dev Records one copy of an entry for `buyer` and counts its price into the escrow.
    /// The payment itself is taken by the calling function, by allowance or by signed authorization.
    function _buy(address buyer, uint256 entryId) internal returns (uint256 price) {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        uint256 roundId = entry.roundId;
        _requireBeforeStart(roundId);
        if (purchaseOf[entryId][buyer] != PurchaseStatus.None) revert AlreadyBought();

        price = entry.price;
        uint64 alreadySold = entry.sold;
        if (alreadySold >= _maxCopies(price, entry.collateral)) revert SoldOut();

        purchaseOf[entryId][buyer] = PurchaseStatus.Bought;
        uint64 sold = alreadySold + 1;
        entry.sold = sold;
        escrowed += price;

        emit ForecastBought(roundId, entryId, buyer, price, sold);
    }

    /// @dev Why an entry can or cannot be claimed.
    enum Claim {
        NotYet,
        Voided,
        Scored,
        Expired,
        Unsold
    }

    /// @dev Decides whether an entry is claimable and at which score.
    /// `Expired` means the reveal deadline passed without a score: the claim is at the unrevealed score
    /// and the caller records it. `Unsold` applies to payouts only: the collateral of an entry without
    /// buyers is free once the round is settled, and the entry itself stays unscored.
    function _claimState(Entry storage entry, bool forPayout) internal view returns (Claim, int64) {
        Round storage round = _rounds[entry.roundId];
        if (round.status == RoundStatus.Voided) return (Claim.Voided, 0);
        if (entry.status != EntryStatus.Committed) return (Claim.Scored, entry.score);
        if (round.status != RoundStatus.Settled) return (Claim.NotYet, 0);
        // Casting is safe: the constant is -1.6e10.
        // forge-lint: disable-next-line(unsafe-typecast)
        if (block.timestamp >= _revealDeadline(round)) return (Claim.Expired, int64(UNREVEALED_SCORE));
        if (forPayout && entry.sold == 0) return (Claim.Unsold, 0);
        return (Claim.NotYet, 0);
    }

    /// @dev A buyer gets the price back in a voided round, and otherwise the price minus the seller's share,
    /// which adds compensation from the collateral when the share is negative.
    function _refundAmount(uint128 price, Claim claim, int64 forecastScore) internal pure returns (uint256) {
        if (claim == Claim.Voided) return price;
        // Casting is safe: the seller's share of a copy is between -1.6 of the price and the price.
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint256(int256(uint256(price)) - ForecastScore.sellerShare(price, forecastScore));
    }

    /// @dev A seller gets the collateral plus the share of every sold copy. The collateral covers 1.6 of
    /// the price for every copy, so the result is never negative.
    function _payoutAmount(Entry storage entry, Claim claim, int64 forecastScore) internal view returns (uint256) {
        uint256 collateral = entry.collateral;
        if (claim == Claim.Voided || claim == Claim.Unsold) return collateral;
        int256 shares = int256(uint256(entry.sold)) * ForecastScore.sellerShare(entry.price, forecastScore);
        // Casting is safe: see above, the losses of all copies fit in the collateral.
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint256(int256(collateral) + shares);
    }

    function _claimRefund(uint256 entryId, address buyer) internal {
        Entry storage entry = _entries[entryId];
        if (entry.status == EntryStatus.None) revert UnknownEntry();
        PurchaseStatus purchase = purchaseOf[entryId][buyer];
        if (purchase == PurchaseStatus.None) revert NotBuyer();
        if (purchase == PurchaseStatus.Refunded) revert RefundAlreadyClaimed();

        (Claim claim, int64 forecastScore) = _claimState(entry, false);
        if (claim == Claim.NotYet) revert NotClaimableYet();
        if (claim == Claim.Expired) _markUnrevealed(entryId, entry);

        uint256 amount = _refundAmount(entry.price, claim, forecastScore);
        purchaseOf[entryId][buyer] = PurchaseStatus.Refunded;
        escrowed -= amount;

        emit RefundClaimed(entry.roundId, entryId, buyer, amount);
        IERC20(usdc).safeTransfer(buyer, amount);
    }

    function _claimPayout(uint256 entryId, Entry storage entry) internal {
        if (entry.payoutClaimed) revert PayoutAlreadyClaimed();

        (Claim claim, int64 forecastScore) = _claimState(entry, true);
        if (claim == Claim.NotYet) revert NotClaimableYet();
        if (claim == Claim.Expired) _markUnrevealed(entryId, entry);

        uint256 amount = _payoutAmount(entry, claim, forecastScore);
        address seller = entry.seller;
        entry.payoutClaimed = true;
        escrowed -= amount;

        emit PayoutClaimed(entry.roundId, entryId, seller, amount);
        IERC20(usdc).safeTransfer(seller, amount);
    }

    /// @dev Records the unrevealed score. The caller has checked that the reveal deadline passed.
    function _markUnrevealed(uint256 entryId, Entry storage entry) internal {
        entry.status = EntryStatus.Unrevealed;
        // Casting is safe: the constant is -1.6e10.
        // forge-lint: disable-next-line(unsafe-typecast)
        entry.score = int64(UNREVEALED_SCORE);
        emit MarkedUnrevealed(entry.roundId, entryId, entry.seller, UNREVEALED_SCORE);
    }

    function _revealDeadline(Round storage round) internal view returns (uint64) {
        return round.settledAt + round.revealWindow;
    }

    /// @dev Pays the oracle and reads the prices of the round's feeds at its start and at its end.
    /// Rejects a wrong number of prices, a price that is not positive or is older than the requested
    /// moment, a start price published at or after the end, and a feed whose exponent differs between
    /// the two moments.
    function _readPrices(Round storage round, bytes[] calldata startData, bytes[] calldata endData)
        internal
        returns (int64[] memory startValues, int64[] memory endValues, uint256 fee)
    {
        // `fee` is the sum for both moments; the end call is paid what is left after the start call.
        uint256 startFee = IPriceSource(priceSource).updateFee(startData);
        fee = startFee + IPriceSource(priceSource).updateFee(endData);
        if (msg.value < fee) revert InsufficientFee();

        bytes32[] memory feedIds = _oracleFeedIds(round.assets, round.benchmark);
        IPriceSource.Price[] memory startPrices =
            IPriceSource(priceSource).pricesAt{value: startFee}(feedIds, round.start, startData);
        IPriceSource.Price[] memory endPrices =
            IPriceSource(priceSource).pricesAt{value: fee - startFee}(feedIds, round.end, endData);

        if (startPrices.length != feedIds.length || endPrices.length != feedIds.length) revert BadOracleData();
        (startValues, endValues) = _acceptedValues(startPrices, endPrices, round.start, round.end);
    }

    /// @dev Takes the price values out of the oracle's answers. A feed is rejected first for a price
    /// the market cannot use at either moment, then for a start price that is not from before the end,
    /// and then for an exponent that changed in between.
    function _acceptedValues(
        IPriceSource.Price[] memory startPrices,
        IPriceSource.Price[] memory endPrices,
        uint64 start,
        uint64 end
    ) internal pure returns (int64[] memory startValues, int64[] memory endValues) {
        startValues = new int64[](startPrices.length);
        endValues = new int64[](startPrices.length);
        for (uint256 feed = 0; feed < startPrices.length; ++feed) {
            if (!_usable(startPrices[feed], start) || !_usable(endPrices[feed], end)) revert BadOraclePrice(feed);
            // A start price published at or after the end would be the end price as well: the feed was
            // silent for the whole round, and the round is left to be voided.
            if (startPrices[feed].publishTime >= end) revert BadOraclePrice(feed);
            if (startPrices[feed].expo != endPrices[feed].expo) revert ExpoMismatch(feed);
            startValues[feed] = startPrices[feed].price;
            endValues[feed] = endPrices[feed].price;
        }
    }

    /// @dev A price the market can use: above zero and published at or after the requested moment.
    function _usable(IPriceSource.Price memory price, uint64 notBefore) internal pure returns (bool) {
        return price.price > 0 && price.publishTime >= notBefore;
    }

    /// @dev Feed ids for the oracle: the basket as stored, with the benchmark appended last
    /// when the round has one (a zero benchmark means the dollar and needs no feed).
    function _oracleFeedIds(bytes32[] memory basket, bytes32 benchmark) internal pure returns (bytes32[] memory) {
        if (benchmark == bytes32(0)) return basket;

        uint256 last = basket.length;
        bytes32[] memory feedIds = new bytes32[](last + 1);
        feedIds[last] = benchmark;
        while (last != 0) {
            --last;
            feedIds[last] = basket[last];
        }
        return feedIds;
    }

    /// @dev Bit `i` is 1 when asset `i` ended higher against the benchmark than it started; a tie is 0.
    /// The values hold the basket and, for a round with a benchmark, one more value for it at the end.
    /// The comparison `end / start > benchmarkEnd / benchmarkStart` is done by cross-multiplying.
    /// Every value is above zero and below 2^63, so a product fits in 126 bits.
    function _higherMask(uint256 assetCount, int64[] memory startValues, int64[] memory endValues)
        internal
        pure
        returns (uint16 mask)
    {
        bool againstBenchmark = startValues.length > assetCount;
        for (uint256 asset = assetCount; asset != 0;) {
            --asset;
            // Casting is safe: the values were checked to be above zero.
            // forge-lint: disable-next-line(unsafe-typecast)
            uint256 gained = uint256(uint64(endValues[asset]));
            // forge-lint: disable-next-line(unsafe-typecast)
            uint256 baseline = uint256(uint64(startValues[asset]));
            if (againstBenchmark) {
                // forge-lint: disable-next-line(unsafe-typecast)
                gained *= uint256(uint64(startValues[assetCount]));
                // forge-lint: disable-next-line(unsafe-typecast)
                baseline *= uint256(uint64(endValues[assetCount]));
            }
            mask <<= 1;
            if (gained > baseline) mask |= 1;
        }
    }

    /// @dev Both arguments fit in 128 bits, so the products cannot overflow.
    function _maxCopies(uint256 price, uint256 collateral) internal pure returns (uint256) {
        return collateral * COLLATERAL_DEN / (price * COLLATERAL_NUM);
    }

    function _validWindow(uint64 window) internal pure returns (bool) {
        return window >= MIN_WINDOW && window <= MAX_SPAN;
    }
}
