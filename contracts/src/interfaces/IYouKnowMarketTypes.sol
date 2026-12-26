// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IYouKnowMarketTypes
/// @notice Structs, events and errors of the forecast market.
/// @dev Rules: docs/specs/contract.md. Struct field order, events and errors are part of the ABI the app reads.
interface IYouKnowMarketTypes {
    // ---------------------------------------------------------------- Types

    enum RoundStatus {
        None,
        Open,
        Settled,
        Voided
    }

    enum EntryStatus {
        None,
        Committed,
        Revealed,
        Unrevealed
    }

    enum PurchaseStatus {
        None,
        Bought,
        Refunded
    }

    struct Round {
        uint64 start;
        uint64 end;
        uint64 revealWindow;
        uint64 voidDelay;
        uint64 settledAt;
        RoundStatus status;
        uint16 outcomes;
        bytes32 benchmark;
        bytes32[] assets;
    }

    struct Entry {
        address seller;
        uint64 roundId;
        EntryStatus status;
        bool payoutClaimed;
        bytes32 commitHash;
        uint128 price;
        uint128 collateral;
        uint64 sold;
        int64 score;
    }

    /// @notice A USDC `TransferWithAuthorization` signed by a participant. The market sets the payee and the amount.
    struct Authorization {
        address from;
        uint256 validAfter;
        uint256 validBefore;
        bytes32 nonce;
        bytes signature;
    }

    // --------------------------------------------------------------- Events

    event RoundOpened(
        uint256 indexed roundId,
        uint64 start,
        uint64 end,
        bytes32[] assets,
        bytes32 benchmark,
        uint64 revealWindow,
        uint64 voidDelay
    );
    event ForecastCommitted(
        uint256 indexed roundId,
        uint256 indexed entryId,
        address indexed seller,
        bytes32 commitHash,
        uint256 price,
        uint256 collateral,
        uint256 maxCopies
    );
    event ForecastBought(
        uint256 indexed roundId, uint256 indexed entryId, address indexed buyer, uint256 price, uint256 sold
    );
    event RoundSettled(
        uint256 indexed roundId,
        uint256 outcomes,
        uint64 settledAt,
        uint64 revealDeadline,
        int64[] startPrices,
        int64[] endPrices
    );
    /// @param probs Probabilities as submitted, before clipping to 20-80%. The score uses the clipped values.
    /// @param salt Salt of the commit, so that the commit hash can be recomputed from the event.
    event ForecastRevealed(
        uint256 indexed roundId,
        uint256 indexed entryId,
        address indexed seller,
        uint16[] probs,
        bytes32 salt,
        int256 score
    );
    event MarkedUnrevealed(uint256 indexed roundId, uint256 indexed entryId, address indexed seller, int256 score);
    event RefundClaimed(uint256 indexed roundId, uint256 indexed entryId, address indexed buyer, uint256 amount);
    event PayoutClaimed(uint256 indexed roundId, uint256 indexed entryId, address indexed seller, uint256 amount);
    event RoundVoided(uint256 indexed roundId);
    event InterceptedReturned(address indexed authorizer, bytes32 indexed nonce, uint256 amount);

    // --------------------------------------------------------------- Errors

    error ZeroAddress();
    error NotOrganizer();
    error NotRelayer();
    error NotBuyer();
    error NotSeller();

    error BadSchedule();
    error BadBasket();
    error BenchmarkInBasket();

    error UnknownRound();
    error UnknownEntry();
    error RoundStarted();
    error RoundNotOpen();
    error RoundNotEnded();
    error RoundNotSettled();
    error VoidTooEarly();

    error AlreadyCommitted();
    error AlreadyBought();
    error AlreadyScored();
    error ZeroHash();
    error BadPrice();
    error BadCollateral();
    error BadScore();
    error SoldOut();

    error InsufficientFee();
    error BadOracleData();
    error BadOraclePrice(uint256 index);
    error ExpoMismatch(uint256 index);
    error EthRefundFailed();

    error RevealWindowOpen();
    error RevealWindowClosed();
    error WrongForecastLength();
    error HashMismatch();

    error NotClaimableYet();
    error RefundAlreadyClaimed();
    error PayoutAlreadyClaimed();

    error AlreadyAccounted();
    error AuthorizationTooLong();
    error NonceNotForThisCommit();
    error NonceReservedForCommits();
    error AuthorizationNotUsed();
    error BadSignature();
    error NoSurplus();
}
