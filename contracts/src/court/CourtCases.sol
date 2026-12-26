// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IArbitrable, ICourtEvidence, IKlerosCourt} from "./IKlerosCourt.sol";

/// @title CourtCases
/// @notice Opens Kleros V1 cases with two possible answers and stores the rulings.
/// @dev Moves no money except the court fee. The inheriting contract decides who may open a case and
/// pays out from the stored ruling in its own functions, so a failed payout cannot block the ruling.
/// There is no appeal function: Kleros V1 accepts appeals only from this contract, so the first ruling is final.
abstract contract CourtCases is IArbitrable, ICourtEvidence {
    enum CaseStatus {
        None,
        Open,
        Ruled
    }

    struct Case {
        CaseStatus status;
        uint8 ruling;
        uint64 ruledAt;
        uint256 disputeId;
    }

    /// @notice Ruling 0 means the jurors refused to decide or the vote was tied.
    uint256 public constant RULING_REFUSED = 0;
    uint256 public constant RULING_CHOICES = 2;

    IKlerosCourt public immutable court;

    /// @notice Kleros subcourt id and juror count, as `abi.encode(uint256, uint256)`.
    bytes public courtExtraData;

    mapping(uint256 caseId => Case) private _cases;
    /// @dev Dispute ids start at 0, so case ids start at 1 and 0 means "not our dispute".
    mapping(uint256 disputeId => uint256 caseId) private _caseOfDispute;

    error ZeroCourt();
    error BadJurorCount();
    error ZeroCaseId();
    error CaseAlreadyOpened();
    error CaseNotOpen();
    error EmptyCaseFile();
    error EmptyEvidence();
    error WrongCourtFee(uint256 sent, uint256 required);
    error NotCourt();
    error UnknownDispute();
    error BadRuling();

    constructor(IKlerosCourt court_, uint256 subcourtId, uint256 jurors) {
        if (address(court_) == address(0)) revert ZeroCourt();
        if (jurors % 2 == 0) revert BadJurorCount();
        court = court_;
        courtExtraData = abi.encode(subcourtId, jurors);
    }

    /// @notice Fee for one case in the native coin, read live from the court.
    function courtFee() public view returns (uint256) {
        return court.arbitrationCost(courtExtraData);
    }

    function getCase(uint256 caseId) public view returns (Case memory) {
        return _cases[caseId];
    }

    /// @inheritdoc IArbitrable
    function rule(uint256 disputeId, uint256 ruling) external {
        if (msg.sender != address(court)) revert NotCourt();
        uint256 caseId = _caseOfDispute[disputeId];
        if (caseId == 0) revert UnknownDispute();
        Case storage courtCase = _cases[caseId];
        if (courtCase.status != CaseStatus.Open) revert CaseNotOpen();
        if (ruling > RULING_CHOICES) revert BadRuling();

        courtCase.status = CaseStatus.Ruled;
        // Casting is safe: the ruling is at most 2.
        // forge-lint: disable-next-line(unsafe-typecast)
        courtCase.ruling = uint8(ruling);
        courtCase.ruledAt = uint64(block.timestamp);
        emit Ruling(court, disputeId, ruling);
    }

    /// @notice Adds evidence to an open case. Anyone may do it; jurors see who sent it.
    function submitEvidence(uint256 caseId, string calldata evidenceURI) external {
        if (_cases[caseId].status != CaseStatus.Open) revert CaseNotOpen();
        if (bytes(evidenceURI).length == 0) revert EmptyEvidence();
        _publishEvidence(caseId, msg.sender, evidenceURI);
    }

    /// @dev Opens a case with the whole `msg.value` as the court fee. The fee must be exact: the court
    /// keeps any excess and seats extra jurors for it.
    function _openCase(uint256 caseId, string memory caseFileURI) internal returns (uint256 disputeId) {
        if (caseId == 0) revert ZeroCaseId();
        Case storage courtCase = _cases[caseId];
        if (courtCase.status != CaseStatus.None) revert CaseAlreadyOpened();
        if (bytes(caseFileURI).length == 0) revert EmptyCaseFile();
        uint256 fee = courtFee();
        if (msg.value != fee) revert WrongCourtFee(msg.value, fee);

        courtCase.status = CaseStatus.Open;
        disputeId = court.createDispute{value: fee}(RULING_CHOICES, courtExtraData);
        courtCase.disputeId = disputeId;
        _caseOfDispute[disputeId] = caseId;

        emit MetaEvidence(caseId, caseFileURI);
        emit Dispute(court, disputeId, caseId, caseId);
    }

    /// @dev Publishes evidence under its author's address. An empty link is skipped.
    function _publishEvidence(uint256 caseId, address party, string memory evidenceURI) internal {
        if (bytes(evidenceURI).length != 0) emit Evidence(court, caseId, party, evidenceURI);
    }
}
