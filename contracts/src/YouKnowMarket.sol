// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IYouKnowMarketTypes} from "./interfaces/IYouKnowMarketTypes.sol";
import {ForecastScore} from "./libraries/ForecastScore.sol";

/// @title YouKnowMarket
/// @notice Forecast market: sellers commit hidden price forecasts with collateral, buyers pay into escrow,
/// and after the round the contract scores each forecast against oracle prices and pays both sides.
/// @dev Rules: docs/specs/contract.md. This version covers rounds, commits and purchases;
/// settlement, reveal and payouts are added in the next delivery stages.
/// The contract has no proxy, no owner transfer and no way to change an address after deployment.
contract YouKnowMarket is IYouKnowMarketTypes, ReentrancyGuard {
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

    /// @dev Both arguments fit in 128 bits, so the products cannot overflow.
    function _maxCopies(uint256 price, uint256 collateral) internal pure returns (uint256) {
        return collateral * COLLATERAL_DEN / (price * COLLATERAL_NUM);
    }

    function _validWindow(uint64 window) internal pure returns (bool) {
        return window >= MIN_WINDOW && window <= MAX_SPAN;
    }
}
