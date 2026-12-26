// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IPriceSource
/// @notice Boundary between the market and the oracle, so that tests can replace Pyth.
/// @dev Rules: docs/specs/contract.md, section 8.
interface IPriceSource {
    struct Price {
        int64 price;
        int32 expo;
        uint64 publishTime;
    }

    /// @notice ETH fee the oracle charges for this update data.
    function updateFee(bytes[] calldata updateData) external view returns (uint256);

    /// @notice Prices of the feeds at a given second, in the order of `feedIds`.
    /// @dev An implementation must only accept the first price published at or after `timestamp`,
    /// so that the caller cannot choose a convenient one.
    /// It must revert when a feed has no such price or the price comes too late.
    function pricesAt(bytes32[] calldata feedIds, uint64 timestamp, bytes[] calldata updateData)
        external
        payable
        returns (Price[] memory);
}
