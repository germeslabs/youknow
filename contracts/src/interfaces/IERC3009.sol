// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IERC3009
/// @notice The part of USDC's EIP-3009 interface the market uses.
/// @dev The transfer takes the signature as bytes, which USDC also accepts from smart wallets (EIP-1271).
interface IERC3009 {
    /// @notice Moves `value` from `from` to `to` with the signed consent of `from`. Anyone can submit it.
    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        bytes memory signature
    ) external;

    /// @notice True once the authorization was used or cancelled. USDC does not tell the two apart.
    function authorizationState(address authorizer, bytes32 nonce) external view returns (bool);

    /// @notice EIP-712 domain separator the authorizations are signed under.
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}
