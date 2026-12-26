// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IPyth
/// @notice The part of the Pyth price feed contract the price source uses.
/// @dev Declared here from the Pyth documentation, so that the SDK is not a dependency.
interface IPyth {
    /// @dev `price * 10^expo` is the price; `conf` is its confidence interval.
    struct Price {
        int64 price;
        uint64 conf;
        int32 expo;
        uint256 publishTime;
    }

    struct PriceFeed {
        bytes32 id;
        Price price;
        Price emaPrice;
    }

    /// @notice Fee in wei for the given price update data.
    function getUpdateFee(bytes[] calldata updateData) external view returns (uint256 feeAmount);

    /// @notice Parses signed update data and returns, for each id, the first price published at or after
    /// `minPublishTime` and not later than `maxPublishTime`: the previous price of the feed must be older
    /// than `minPublishTime`. Reverts when any id has no such price.
    function parsePriceFeedUpdatesUnique(
        bytes[] calldata updateData,
        bytes32[] calldata priceIds,
        uint64 minPublishTime,
        uint64 maxPublishTime
    ) external payable returns (PriceFeed[] memory priceFeeds);
}
