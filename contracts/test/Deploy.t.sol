// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {PythPriceSource} from "../src/PythPriceSource.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";
import {MockPyth} from "./mocks/MockPyth.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";

/// @dev The deployment script: who may run it, and what it deploys.
contract DeployTest is Test {
    Deploy internal script;
    address internal relayer = makeAddr("relayer");

    function setUp() public {
        script = new Deploy();
        vm.chainId(script.BASE_SEPOLIA());
        vm.etch(script.USDC(), address(new MockUSDC()).code);
        vm.etch(script.PYTH(), address(new MockPyth()).code);
    }

    function test_Deploy_TheSenderIsTheOrganizer() public {
        (PythPriceSource source, YouKnowMarket market) = script.deploy(DEFAULT_SENDER, relayer);
        assertEq(market.organizer(), DEFAULT_SENDER);
        assertEq(market.relayer(), relayer);
        assertEq(market.usdc(), script.USDC());
        assertEq(market.priceSource(), address(source));
        assertEq(source.pyth(), script.PYTH());
        assertEq(source.maxDelay(), 60);
    }

    function test_Deploy_RejectsAnotherKey() public {
        vm.expectRevert("Deploy: the key does not belong to ORGANIZER");
        script.deploy(makeAddr("organizer"), relayer);
    }

    function test_Deploy_RejectsOneWalletForBothRoles() public {
        vm.expectRevert("Deploy: the organizer and the relayer must be different wallets");
        script.deploy(DEFAULT_SENDER, DEFAULT_SENDER);
    }

    function test_Deploy_RejectsAZeroAddress() public {
        vm.expectRevert("Deploy: ORGANIZER is the zero address");
        script.deploy(address(0), relayer);
        vm.expectRevert("Deploy: RELAYER is the zero address");
        script.deploy(DEFAULT_SENDER, address(0));
    }

    function test_Deploy_RejectsMissingContracts() public {
        bytes memory pythCode = script.PYTH().code;
        vm.etch(script.PYTH(), "");
        vm.expectRevert("Deploy: no Pyth contract at the expected address");
        script.deploy(DEFAULT_SENDER, relayer);

        vm.etch(script.PYTH(), pythCode);
        vm.etch(script.USDC(), "");
        vm.expectRevert("Deploy: no USDC contract at the expected address");
        script.deploy(DEFAULT_SENDER, relayer);
    }

    function test_Deploy_RejectsAnotherChain() public {
        vm.chainId(8453);
        vm.expectRevert("Deploy: this script is for Base Sepolia only");
        script.deploy(DEFAULT_SENDER, relayer);
    }
}
