// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {PythPriceSource} from "../src/PythPriceSource.sol";
import {YouKnowMarket} from "../src/YouKnowMarket.sol";

/// @title Deploy
/// @notice Deploys the Pyth price source and the market to Base Sepolia.
/// @dev Rules: docs/specs/contract.md, sections 6 and 8. How to run it: contracts/README.md.
/// The wallet that sends the transactions becomes the organizer for good, and the relayer cannot be changed
/// either. So both addresses are named separately, in `ORGANIZER` and `RELAYER`, and a run with another key
/// stops before anything is sent. The key itself comes from a Foundry keystore, never from a file here.
contract Deploy is Script {
    uint256 public constant BASE_SEPOLIA = 84532;
    address public constant USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;
    address public constant PYTH = 0xA2aa501b19aff244D90cc15a4Cf739D2725B5729;

    /// @dev How long after the requested second a Pyth price is still accepted.
    uint64 public constant MAX_DELAY = 60;

    function run() external returns (PythPriceSource source, YouKnowMarket market) {
        return deploy(vm.envAddress("ORGANIZER"), vm.envAddress("RELAYER"));
    }

    function deploy(address organizer, address relayer) public returns (PythPriceSource source, YouKnowMarket market) {
        require(block.chainid == BASE_SEPOLIA, "Deploy: this script is for Base Sepolia only");
        require(organizer != address(0), "Deploy: ORGANIZER is the zero address");
        require(relayer != address(0), "Deploy: RELAYER is the zero address");
        require(relayer != organizer, "Deploy: the organizer and the relayer must be different wallets");
        require(USDC.code.length != 0, "Deploy: no USDC contract at the expected address");
        require(IERC20Metadata(USDC).decimals() == 6, "Deploy: USDC must have 6 decimals");
        require(PYTH.code.length != 0, "Deploy: no Pyth contract at the expected address");

        vm.startBroadcast();
        (, address sender,) = vm.readCallers();
        require(sender == organizer, "Deploy: the key does not belong to ORGANIZER");

        // Plain `new`: with a salt the CREATE2 factory would become the organizer.
        source = new PythPriceSource(PYTH, MAX_DELAY);
        market = new YouKnowMarket(USDC, address(source), relayer);
        vm.stopBroadcast();

        require(source.pyth() == PYTH && source.maxDelay() == MAX_DELAY, "Deploy: price source mismatch");
        require(market.usdc() == USDC, "Deploy: USDC mismatch");
        require(market.priceSource() == address(source), "Deploy: price source address mismatch");
        require(market.organizer() == organizer, "Deploy: organizer mismatch");
        require(market.relayer() == relayer, "Deploy: relayer mismatch");

        console.log("market      ", address(market));
        console.log("price source", address(source));
        console.log("organizer   ", organizer);
        console.log("relayer     ", relayer);
        // A mistyped address would be the relayer for good: the real one usually has a balance or a history.
        console.log("relayer balance, wei", relayer.balance);
        console.log("relayer nonce       ", vm.getNonce(relayer));
    }
}
