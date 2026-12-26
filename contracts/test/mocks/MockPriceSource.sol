// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IPriceSource} from "../../src/interfaces/IPriceSource.sol";

/// @dev Price source for tests. It returns the prices stored for a timestamp, charges a fee that depends
/// on the update data, and records every request so a test can check what the market asked for.
contract MockPriceSource is IPriceSource {
    struct Request {
        bytes32[] feedIds;
        uint64 timestamp;
        bytes32 dataHash;
        uint256 paid;
    }

    /// @dev Charged for every call.
    uint256 public fee;
    /// @dev Charged on top for every byte of update data.
    uint256 public feePerByte;

    mapping(uint64 timestamp => Price[]) internal _prices;
    Request[] internal _requests;

    error WrongFee(uint256 sent, uint256 required);

    function setFee(uint256 fee_) external {
        fee = fee_;
    }

    function setFeePerByte(uint256 feePerByte_) external {
        feePerByte = feePerByte_;
    }

    function setPrices(uint64 timestamp, Price[] calldata prices) external {
        delete _prices[timestamp];
        for (uint256 i = 0; i < prices.length; ++i) {
            _prices[timestamp].push(prices[i]);
        }
    }

    function requestCount() external view returns (uint256) {
        return _requests.length;
    }

    function request(uint256 index) external view returns (Request memory) {
        return _requests[index];
    }

    function updateFee(bytes[] calldata updateData) public view returns (uint256 total) {
        total = fee;
        for (uint256 i = 0; i < updateData.length; ++i) {
            total += feePerByte * updateData[i].length;
        }
    }

    function pricesAt(bytes32[] calldata feedIds, uint64 timestamp, bytes[] calldata updateData)
        external
        payable
        returns (Price[] memory)
    {
        uint256 required = updateFee(updateData);
        if (msg.value != required) revert WrongFee(msg.value, required);
        _requests.push(
            Request({
                feedIds: feedIds, timestamp: timestamp, dataHash: keccak256(abi.encode(updateData)), paid: msg.value
            })
        );
        return _prices[timestamp];
    }
}
