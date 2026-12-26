// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IPriceSource} from "./interfaces/IPriceSource.sol";
import {IPyth} from "./interfaces/IPyth.sol";

/// @title PythPriceSource
/// @notice Reads prices at a given second from Pyth for the forecast market.
/// @dev Rules: docs/specs/contract.md, section 8. For each feed only the first price published at or
/// after the requested second is accepted, and only if it came within `maxDelay` seconds. The caller
/// therefore cannot choose a convenient price. Errors of the Pyth contract pass through unchanged.
contract PythPriceSource is IPriceSource {
    /// @notice The Pyth price feed contract.
    address public immutable pyth;

    /// @notice How many seconds after the requested one a price is still accepted.
    uint64 public immutable maxDelay;

    error ZeroPythAddress();
    error WrongFee(uint256 sent, uint256 required);

    constructor(address pyth_, uint64 maxDelay_) {
        if (pyth_ == address(0)) revert ZeroPythAddress();
        pyth = pyth_;
        maxDelay = maxDelay_;
    }

    /// @notice ETH fee Pyth charges for this update data.
    function updateFee(bytes[] calldata updateData) external view returns (uint256) {
        return IPyth(pyth).getUpdateFee(updateData);
    }

    /// @notice Prices of the feeds at `timestamp`, in the order of `feedIds`.
    /// @dev Requires exactly the fee: Pyth keeps any excess.
    function pricesAt(bytes32[] calldata feedIds, uint64 timestamp, bytes[] calldata updateData)
        external
        payable
        returns (Price[] memory prices)
    {
        uint256 fee = IPyth(pyth).getUpdateFee(updateData);
        if (msg.value != fee) revert WrongFee(msg.value, fee);

        IPyth.PriceFeed[] memory feeds =
            IPyth(pyth).parsePriceFeedUpdatesUnique{value: fee}(updateData, feedIds, timestamp, timestamp + maxDelay);

        uint256 count = feeds.length;
        prices = new Price[](count);
        for (uint256 i = 0; i < count; ++i) {
            IPyth.Price memory price = feeds[i].price;
            // Casting is safe: Pyth accepted the publish time as a uint64 bound above.
            // forge-lint: disable-next-line(unsafe-typecast)
            prices[i] = Price({price: price.price, expo: price.expo, publishTime: uint64(price.publishTime)});
        }
    }
}
