// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IYouKnowMarketTypes} from "./IYouKnowMarketTypes.sol";

/// @title IYouKnowMarket
/// @notice Interface of the forecast market: rounds, escrow, scoring and payouts.
/// @dev Rules: docs/specs/contract.md.
interface IYouKnowMarket is IYouKnowMarketTypes {
    // --------------------------------------------------------------- Rounds

    /// @notice Opens a round. Organizer only.
    function openRound(
        uint64 start,
        uint64 duration,
        bytes32[] calldata assets,
        bytes32 benchmark,
        uint64 revealWindow,
        uint64 voidDelay
    ) external returns (uint256 roundId);

    /// @notice Settles an ended round with oracle prices for its start and its end. Anyone can call.
    /// @dev The caller pays the oracle fee in ETH; the excess is returned.
    function settleRound(uint256 roundId, bytes[] calldata startData, bytes[] calldata endData) external payable;

    /// @notice Voids a round that nobody settled within the void delay. Everyone gets their own money back.
    function voidRound(uint256 roundId) external;

    // ----------------------------------------------- Commits and purchases

    /// @notice Commits a hidden forecast and deposits the collateral. Requires a USDC allowance.
    function commitForecast(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)
        external
        returns (uint256 entryId);

    /// @notice Buys one copy of an entry. Requires a USDC allowance.
    function buyForecast(uint256 entryId) external;

    /// @notice Same as `commitForecast`, paid with a signed authorization. Relayer only; `auth.from` is the seller.
    function commitForecastWithAuthorization(
        uint256 roundId,
        bytes32 commitHash,
        uint256 price,
        uint256 collateral,
        Authorization calldata auth
    ) external returns (uint256 entryId);

    /// @notice Same as `buyForecast`, paid with a signed authorization. Relayer only; `auth.from` is the buyer.
    function buyForecastWithAuthorization(uint256 entryId, Authorization calldata auth) external;

    // ---------------------------------------------------- Reveal and score

    /// @notice Reveals a forecast and stores its score. Anyone who knows the forecast can call.
    function revealForecast(uint256 entryId, uint16[] calldata probs, bytes32 salt) external;

    /// @notice Gives the worst score to an entry that was not revealed in time.
    function markUnrevealed(uint256 entryId) external;

    // -------------------------------------------------------------- Payouts

    /// @notice Buyer claims the refund for their copy.
    function claimRefund(uint256 entryId) external;

    /// @notice Anyone triggers a buyer's refund. The money goes to the buyer.
    function claimRefundFor(uint256 entryId, address buyer) external;

    /// @notice Seller claims the earnings and the remaining collateral of an entry.
    function claimPayout(uint256 entryId) external;

    /// @notice Anyone triggers a seller's payout. The money goes to the seller.
    function claimPayoutFor(uint256 entryId) external;

    /// @notice Returns to the signer a payment that reached the market outside its functions. Organizer only.
    function returnIntercepted(uint256 value, Authorization calldata auth) external;

    // ----------------------------------------------------------------- Read

    function getRound(uint256 roundId) external view returns (Round memory);

    function getEntry(uint256 entryId) external view returns (Entry memory);

    /// @return The seller's entry in the round, or 0 if there is none.
    function entryIdOf(uint256 roundId, address seller) external view returns (uint256);

    function purchaseOf(uint256 entryId, address buyer) external view returns (PurchaseStatus);

    function claimableRefund(uint256 entryId, address buyer) external view returns (bool ready, uint256 amount);

    function claimablePayout(uint256 entryId) external view returns (bool ready, uint256 amount);

    function maxCopies(uint256 entryId) external view returns (uint256);

    /// @return `settledAt + revealWindow` for a settled round and 0 otherwise.
    function revealDeadline(uint256 roundId) external view returns (uint64);

    function roundCount() external view returns (uint256);

    function entryCount() external view returns (uint256);

    function commitHashOf(uint256 roundId, address seller, uint16[] calldata probs, bytes32 salt)
        external
        pure
        returns (bytes32);

    /// @return The nonce a seller's USDC authorization must carry to pay for exactly this commit.
    /// It starts with `COMMIT_NONCE_TAG`.
    function commitNonceOf(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)
        external
        view
        returns (bytes32);

    /// @return The seller's share of one copy: positive is earned, negative is lost from the collateral.
    function sellerShare(uint256 price, int256 score) external pure returns (int256);

    function usdc() external view returns (address);

    function priceSource() external view returns (address);

    function organizer() external view returns (address);

    function relayer() external view returns (address);

    /// @notice Total of unpaid deposits. USDC above it reached the market outside its functions.
    function escrowed() external view returns (uint256);

    /// @notice Whether a signed payment is already accounted for by a commit, a purchase or a return.
    function accounted(address authorizer, bytes32 nonce) external view returns (bool);

    function MAX_ASSETS() external view returns (uint256);

    function PRICE_STEP() external view returns (uint256);

    function COLLATERAL_NUM() external view returns (uint256);

    function COLLATERAL_DEN() external view returns (uint256);

    function MAX_SPAN() external view returns (uint64);

    function MIN_WINDOW() external view returns (uint64);

    function SCORE_SCALE() external view returns (int256);

    function UNREVEALED_SCORE() external view returns (int256);

    function MIN_PROBABILITY() external view returns (uint16);

    function MAX_PROBABILITY() external view returns (uint16);

    /// @return First 8 bytes of every commit nonce. A purchase cannot be paid with a nonce that starts with them.
    function COMMIT_NONCE_TAG() external view returns (bytes8);
}
