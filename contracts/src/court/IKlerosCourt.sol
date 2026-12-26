// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IKlerosCourt
/// @notice The part of the ERC-792 arbitrator interface we call on Kleros V1 (KlerosLiquid).
interface IKlerosCourt {
    function createDispute(uint256 choices, bytes calldata extraData) external payable returns (uint256 disputeId);
    function arbitrationCost(bytes calldata extraData) external view returns (uint256 cost);
}

/// @title IArbitrable
/// @notice ERC-792: the contract that receives a ruling.
interface IArbitrable {
    event Ruling(IKlerosCourt indexed _arbitrator, uint256 indexed _disputeID, uint256 _ruling);

    function rule(uint256 disputeId, uint256 ruling) external;
}

/// @title ICourtEvidence
/// @notice ERC-1497 events. The Kleros interface and jurors read a case from them.
/// @dev Strings are `/ipfs/<CID>` links to JSON files.
interface ICourtEvidence {
    event MetaEvidence(uint256 indexed _metaEvidenceID, string _evidence);
    event Evidence(
        IKlerosCourt indexed _arbitrator, uint256 indexed _evidenceGroupID, address indexed _party, string _evidence
    );
    event Dispute(
        IKlerosCourt indexed _arbitrator, uint256 indexed _disputeID, uint256 _metaEvidenceID, uint256 _evidenceGroupID
    );
}
