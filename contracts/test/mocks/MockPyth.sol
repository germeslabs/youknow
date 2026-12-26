// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IPyth} from "../../src/interfaces/IPyth.sol";

/// @dev Stand-in for Pyth in tests. Each element of the update data is an ABI-encoded list of
/// `(id, price, expo, publishTime, prevPublishTime)`, where `prevPublishTime` is the time of the feed's
/// previous price. The uniqueness rule and the fee rule follow the real contract.
contract MockPyth is IPyth {
    struct Update {
        bytes32 id;
        int64 price;
        int32 expo;
        uint64 publishTime;
        uint64 prevPublishTime;
    }

    uint256 public feePerPrice = 10;

    error InsufficientFee();
    error PriceFeedNotFoundWithinRange();

    function setFeePerPrice(uint256 fee) external {
        feePerPrice = fee;
    }

    function getUpdateFee(bytes[] calldata updateData) public view returns (uint256 feeAmount) {
        for (uint256 i = 0; i < updateData.length; ++i) {
            feeAmount += abi.decode(updateData[i], (Update[])).length * feePerPrice;
        }
    }

    function parsePriceFeedUpdatesUnique(
        bytes[] calldata updateData,
        bytes32[] calldata priceIds,
        uint64 minPublishTime,
        uint64 maxPublishTime
    ) external payable returns (PriceFeed[] memory priceFeeds) {
        if (msg.value < getUpdateFee(updateData)) revert InsufficientFee();

        priceFeeds = new PriceFeed[](priceIds.length);
        for (uint256 k = 0; k < priceIds.length; ++k) {
            bool found = false;
            for (uint256 i = 0; i < updateData.length && !found; ++i) {
                Update[] memory updates = abi.decode(updateData[i], (Update[]));
                for (uint256 j = 0; j < updates.length && !found; ++j) {
                    Update memory u = updates[j];
                    if (
                        u.id == priceIds[k] && u.prevPublishTime < minPublishTime && minPublishTime <= u.publishTime
                            && u.publishTime <= maxPublishTime
                    ) {
                        Price memory price = Price({price: u.price, conf: 0, expo: u.expo, publishTime: u.publishTime});
                        priceFeeds[k] = PriceFeed({id: u.id, price: price, emaPrice: price});
                        found = true;
                    }
                }
            }
            if (!found) revert PriceFeedNotFoundWithinRange();
        }
    }
}
