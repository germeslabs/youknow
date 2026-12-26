// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {CourtCases} from "../../src/court/CourtCases.sol";
import {IArbitrable, ICourtEvidence, IKlerosCourt} from "../../src/court/IKlerosCourt.sol";
import {MockKlerosCourt} from "../mocks/MockKlerosCourt.sol";

contract CourtCasesHarness is CourtCases {
    constructor(IKlerosCourt court_, uint256 subcourtId, uint256 jurors) CourtCases(court_, subcourtId, jurors) {}

    function open(uint256 caseId, string calldata file, string calldata evidence)
        external
        payable
        returns (uint256 id)
    {
        id = _openCase(caseId, file);
        _publishEvidence(caseId, msg.sender, evidence);
    }
}

contract CourtCasesTest is Test {
    string constant FILE = "/ipfs/case";
    string constant EVIDENCE = "/ipfs/evidence";

    MockKlerosCourt court;
    CourtCasesHarness cases;
    uint256 fee;

    function setUp() public {
        court = new MockKlerosCourt();
        cases = new CourtCasesHarness(court, 4, 3);
        fee = cases.courtFee();
        vm.deal(address(this), 10 ether);
    }

    function test_constructor_rejectsBadArguments() public {
        vm.expectRevert(CourtCases.ZeroCourt.selector);
        new CourtCasesHarness(IKlerosCourt(address(0)), 4, 3);
        vm.expectRevert(CourtCases.BadJurorCount.selector);
        new CourtCasesHarness(court, 4, 2);
        vm.expectRevert(CourtCases.BadJurorCount.selector);
        new CourtCasesHarness(court, 4, 0);
    }

    function test_open_paysTheCourtAndEmitsTheCase() public {
        assertEq(fee, 0.06 ether);
        vm.expectEmit(address(cases));
        emit ICourtEvidence.MetaEvidence(7, FILE);
        vm.expectEmit(address(cases));
        emit ICourtEvidence.Dispute(court, 0, 7, 7);
        vm.expectEmit(address(cases));
        emit ICourtEvidence.Evidence(court, 7, address(this), EVIDENCE);
        cases.open{value: fee}(7, FILE, EVIDENCE);

        assertEq(address(court).balance, fee);
        assertEq(address(cases).balance, 0);
        assertEq(uint8(cases.getCase(7).status), uint8(CourtCases.CaseStatus.Open));
    }

    function test_open_requiresTheExactLiveFee() public {
        vm.expectRevert(abi.encodeWithSelector(CourtCases.WrongCourtFee.selector, fee - 1, fee));
        cases.open{value: fee - 1}(1, FILE, "");
        vm.expectRevert(abi.encodeWithSelector(CourtCases.WrongCourtFee.selector, fee + 1, fee));
        cases.open{value: fee + 1}(1, FILE, "");
        court.setFeePerJuror(0.05 ether);
        vm.expectRevert(abi.encodeWithSelector(CourtCases.WrongCourtFee.selector, fee, 0.15 ether));
        cases.open{value: fee}(1, FILE, "");
    }

    function test_open_rejectsBadCases() public {
        vm.expectRevert(CourtCases.ZeroCaseId.selector);
        cases.open{value: fee}(0, FILE, "");
        vm.expectRevert(CourtCases.EmptyCaseFile.selector);
        cases.open{value: fee}(1, "", "");
        cases.open{value: fee}(1, FILE, "");
        vm.expectRevert(CourtCases.CaseAlreadyOpened.selector);
        cases.open{value: fee}(1, FILE, "");
        court.giveRuling(0, 1);
        vm.expectRevert(CourtCases.CaseAlreadyOpened.selector);
        cases.open{value: fee}(1, FILE, "");
    }

    function test_rule_storesEachRulingForItsOwnCase() public {
        for (uint256 i; i < 3; ++i) {
            cases.open{value: fee}(10 + i, FILE, "");
        }
        // Ruled out of order: the ruling must follow the dispute, not the order of cases.
        for (uint256 i = 3; i > 0; --i) {
            vm.expectEmit(address(cases));
            emit IArbitrable.Ruling(court, i - 1, i - 1);
            court.giveRuling(i - 1, i - 1);
        }
        for (uint256 i; i < 3; ++i) {
            CourtCases.Case memory c = cases.getCase(10 + i);
            assertEq(uint8(c.status), uint8(CourtCases.CaseStatus.Ruled));
            assertEq(c.ruling, i);
            assertEq(c.disputeId, i);
            assertEq(c.ruledAt, block.timestamp);
        }
    }

    function test_rule_onlyCourtOnceAndInRange() public {
        cases.open{value: fee}(1, FILE, "");
        vm.expectRevert(CourtCases.NotCourt.selector);
        cases.rule(0, 1);
        vm.prank(address(court));
        vm.expectRevert(CourtCases.UnknownDispute.selector);
        cases.rule(5, 1);
        vm.expectRevert(CourtCases.BadRuling.selector);
        court.giveRuling(0, 3);
        court.giveRuling(0, 2);
        vm.expectRevert(CourtCases.CaseNotOpen.selector);
        court.giveRuling(0, 1);
        assertEq(cases.getCase(1).ruling, 2);
    }

    function test_evidence_onlyWhileTheCaseIsOpen() public {
        vm.expectRevert(CourtCases.CaseNotOpen.selector);
        cases.submitEvidence(1, EVIDENCE);
        cases.open{value: fee}(1, FILE, "");
        vm.expectRevert(CourtCases.EmptyEvidence.selector);
        cases.submitEvidence(1, "");
        address party = makeAddr("party");
        vm.expectEmit(address(cases));
        emit ICourtEvidence.Evidence(court, 1, party, EVIDENCE);
        vm.prank(party);
        cases.submitEvidence(1, EVIDENCE);
        court.giveRuling(0, 0);
        vm.expectRevert(CourtCases.CaseNotOpen.selector);
        cases.submitEvidence(1, EVIDENCE);
    }
}

/// @notice Opens a case in the real court on a fork. Skipped unless SEPOLIA_RPC_URL or GNOSIS_RPC_URL is set.
contract CourtCasesForkTest is Test {
    function test_fork_sepoliaCourt4() public {
        _openAndRule("SEPOLIA_RPC_URL", 0x90992fb4E15ce0C59aEFfb376460Fda4Ee19C879, 4);
    }

    function test_fork_gnosisCourt21() public {
        _openAndRule("GNOSIS_RPC_URL", 0x9C1dA9A04925bDfDedf0f6421bC7EEa8305F9002, 21);
    }

    function _openAndRule(string memory rpcVariable, address courtAddress, uint256 subcourtId) private {
        string memory rpc = vm.envOr(rpcVariable, string(""));
        vm.skip(bytes(rpc).length == 0);
        vm.createSelectFork(rpc);
        CourtCasesHarness cases = new CourtCasesHarness(IKlerosCourt(courtAddress), subcourtId, 3);
        uint256 fee = cases.courtFee();
        assertGt(fee, 0);
        vm.deal(address(this), fee);
        uint256 before = courtAddress.balance;
        uint256 disputeId = cases.open{value: fee}(1, "/ipfs/case", "");
        assertEq(courtAddress.balance - before, fee);
        vm.prank(courtAddress);
        cases.rule(disputeId, 1);
        assertEq(cases.getCase(1).ruling, 1);
    }
}
