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
/// A callback that reverts makes the transfer revert with the same error.
contract MockReentrantToken {
    bytes public callback;

    function setCallback(bytes calldata callback_) external {
        callback = callback_;
    }

    function transferFrom(address, address, uint256) external returns (bool) {
        return _callBack();
    }

    function transfer(address, uint256) external returns (bool) {
        return _callBack();
    }

    function _callBack() internal returns (bool) {
        bytes memory data = callback;
        if (data.length == 0) return true;
        // One shot: a transfer made by the inner call does not call back again.
        delete callback;
        (bool ok, bytes memory result) = msg.sender.call(data);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        return true;
    }
}
