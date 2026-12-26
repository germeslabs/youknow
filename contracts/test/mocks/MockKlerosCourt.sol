// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IArbitrable, IKlerosCourt} from "../../src/court/IKlerosCourt.sol";

/// @notice Court for tests: the fee is per juror and the test decides the ruling. Dispute ids start at 0.
contract MockKlerosCourt is IKlerosCourt {
    uint256 public feePerJuror = 0.02 ether;
    address[] public arbitrated;

    function setFeePerJuror(uint256 fee) external {
        feePerJuror = fee;
    }

    function arbitrationCost(bytes calldata extraData) public view returns (uint256) {
        (, uint256 jurors) = abi.decode(extraData, (uint256, uint256));
        return feePerJuror * jurors;
    }

    function createDispute(uint256, bytes calldata extraData) external payable returns (uint256 disputeId) {
        require(msg.value >= arbitrationCost(extraData), "fee");
        disputeId = arbitrated.length;
        arbitrated.push(msg.sender);
    }

    function giveRuling(uint256 disputeId, uint256 ruling) external {
        IArbitrable(arbitrated[disputeId]).rule(disputeId, ruling);
    }
}
