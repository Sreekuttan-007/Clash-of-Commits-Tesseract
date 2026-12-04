// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {System, SystemDeployer} from "./SystemDeployer.sol";
import {EventAdapter} from "../src/EventAdapter.sol";

/// @notice Deploys the system, authorises the oracle signing key and writes the addresses to
///         deployments/<chainId>.json for the relayer and the web app.
/// @dev Env: DEPLOYER_PRIVATE_KEY (also the admin; use a timelocked multisig outside local
///      testing) and ORACLE_ADDRESS (the address of the signing key, not its private key).
contract Deploy is Script, SystemDeployer {
    function run() external returns (System memory s) {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address oracle = vm.envAddress("ORACLE_ADDRESS");
        address admin = vm.addr(deployerKey);

        vm.startBroadcast(deployerKey);
        s = _deploySystem(admin);
        s.adapter.grantRole(s.adapter.ORACLE_SIGNER_ROLE(), oracle);
        vm.stopBroadcast();

        _writeDeployment(s);
        console.log("Registry   ", address(s.registry));
        console.log("Vault      ", address(s.vault));
        console.log("Engine     ", address(s.engine));
        console.log("Adapter    ", address(s.adapter));
    }

    function _writeDeployment(System memory s) private {
        string memory key = "deployment";
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeUint(key, "deployBlock", block.number);
        vm.serializeAddress(key, "registry", address(s.registry));
        vm.serializeAddress(key, "vault", address(s.vault));
        vm.serializeAddress(key, "trampoline", address(s.trampoline));
        vm.serializeAddress(key, "adapter", address(s.adapter));
        vm.serializeAddress(key, "engine", address(s.engine));
        vm.serializeAddress(key, "releaseSeverityCondition", address(s.severity));
        vm.serializeAddress(key, "maintainerApprovalCondition", address(s.approval));
        string memory json = vm.serializeAddress(key, "blastRadius", address(s.blast));
        vm.writeJson(json, string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), ".json"));
    }
}
