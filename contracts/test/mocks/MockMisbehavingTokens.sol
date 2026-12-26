// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @dev A token whose transfers report failure by returning false instead of reverting.
contract MockFalseToken {
    function transferFrom(address, address, uint256) external pure returns (bool) {
        return false;
    }

    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }
}

/// @dev A token that calls back into the caller during a transfer, with the call data set by the test.
contract MockReentrantToken {
    bytes public callback;

    function setCallback(bytes calldata callback_) external {
        callback = callback_;
    }

    function transferFrom(address, address, uint256) external returns (bool) {
        if (callback.length == 0) return true;
        (bool ok, bytes memory result) = msg.sender.call(callback);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        return true;
    }
}
