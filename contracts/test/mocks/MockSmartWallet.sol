// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";

/// @dev Smallest smart wallet for tests: a signature is valid when its owner key made it (EIP-1271).
contract MockSmartWallet is IERC1271 {
    address public immutable owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes4) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        if (err == ECDSA.RecoverError.NoError && recovered == owner) return IERC1271.isValidSignature.selector;
        return 0xffffffff;
    }
}

/// @dev A smart wallet that answers EIP-1271 with the magic value followed by a second word.
/// USDC accepts such an answer, because it reads only the first word.
contract MockWideAnswerWallet {
    address public immutable owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes32, uint256) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        bool valid = err == ECDSA.RecoverError.NoError && recovered == owner;
        return (valid ? bytes32(IERC1271.isValidSignature.selector) : bytes32(0), 1);
    }
}

/// @dev A wallet whose EIP-1271 answer USDC rejects: `answer` is returned as it is, whatever is asked,
/// or used as the revert data when the wallet is set to revert.
contract MockRawAnswerWallet {
    bytes internal _answer;
    bool internal _reverts;

    constructor(bytes memory answer, bool reverts) {
        _answer = answer;
        _reverts = reverts;
    }

    fallback() external {
        bytes memory answer = _answer;
        bool reverts = _reverts;
        assembly {
            if reverts { revert(add(answer, 32), mload(answer)) }
            return(add(answer, 32), mload(answer))
        }
    }
}

/// @dev A smart wallet whose key is a session key: it accepts the key's signatures only until `sessionEnd`.
contract MockSessionWallet is IERC1271 {
    address public immutable sessionKey;
    uint256 public immutable sessionEnd;

    constructor(address sessionKey_, uint256 sessionEnd_) {
        sessionKey = sessionKey_;
        sessionEnd = sessionEnd_;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes4) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        bool valid = err == ECDSA.RecoverError.NoError && recovered == sessionKey && block.timestamp < sessionEnd;
        return valid ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }
}
