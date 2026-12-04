// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EventAdapter} from "../src/EventAdapter.sol";

/// @notice Deploys the three contracts, wires the adapter to the engine and writes the
///         addresses to deployments/<chainId>.json for the relayer and frontend.
/// @dev Env: DEPLOYER_PRIVATE_KEY, ORACLE_ADDRESS.
contract Deploy is Script {
    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address oracle = vm.envAddress("ORACLE_ADDRESS");
        address admin = vm.addr(deployerKey);

        vm.startBroadcast(deployerKey);
        ProjectRegistry registry = new ProjectRegistry();
        CommitmentEngine engine = new CommitmentEngine(registry, admin);
        EventAdapter adapter = new EventAdapter(engine, admin, oracle);
        engine.grantRole(engine.ADAPTER_ROLE(), address(adapter));
        vm.stopBroadcast();

        string memory key = "deployment";
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeUint(key, "deployedAtBlock", block.number);
        vm.serializeAddress(key, "registry", address(registry));
        vm.serializeAddress(key, "engine", address(engine));
        string memory json = vm.serializeAddress(key, "adapter", address(adapter));
        string memory path = string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);

        console.log("ProjectRegistry ", address(registry));
        console.log("CommitmentEngine", address(engine));
        console.log("EventAdapter    ", address(adapter));
    }
}
