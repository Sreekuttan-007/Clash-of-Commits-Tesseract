// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {ActionKind, ReleaseKind} from "../src/Types.sol";

/// @notice Sets up the problem statement's example scenario on a fresh deployment:
///         Library A, two downstream projects, and a chain of commitments.
///
///   #0  project-b: WHEN lib-a ships a Major+ release  THEN open a 1 ETH migration bounty
///   #1  project-c: WHEN #0 pays out                   THEN open a 0.5 ETH migration bounty
///   #2  project-b: WHEN #0 pays out                   THEN grant 0.1 ETH to lib-a's maintainer
///   #3  project-c: WHEN #1 pays out                   THEN grant 0.05 ETH to lib-a's maintainer
///
/// @dev Env: LIB_A_PRIVATE_KEY, PROJECT_B_PRIVATE_KEY, PROJECT_C_PRIVATE_KEY.
contract SeedDemo is Script {
    function run() external {
        string memory path = string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), ".json");
        string memory json = vm.readFile(path);
        ProjectRegistry registry = ProjectRegistry(vm.parseJsonAddress(json, ".registry"));
        CommitmentEngine engine = CommitmentEngine(vm.parseJsonAddress(json, ".engine"));

        uint256 libKey = vm.envUint("LIB_A_PRIVATE_KEY");
        uint256 bKey = vm.envUint("PROJECT_B_PRIVATE_KEY");
        uint256 cKey = vm.envUint("PROJECT_C_PRIVATE_KEY");
        address libMaintainer = vm.addr(libKey);
        uint64 expiry = uint64(block.timestamp + 7 days);

        vm.broadcast(libKey);
        bytes32 libA = registry.registerProject("acme/lib-a", new bytes32[](0));

        bytes32[] memory onA = new bytes32[](1);
        onA[0] = libA;

        vm.startBroadcast(bKey);
        bytes32 projectB = registry.registerProject("acme/project-b", onA);
        uint256 bBounty = engine.createReleaseCommitment{value: 1 ether}(
            projectB, libA, ReleaseKind.Major, ActionKind.Bounty, address(0), expiry
        );
        vm.stopBroadcast();

        vm.startBroadcast(cKey);
        bytes32 projectC = registry.registerProject("acme/project-c", onA);
        uint256 cBounty =
            engine.createCascadeCommitment{value: 0.5 ether}(projectC, bBounty, ActionKind.Bounty, address(0), expiry);
        vm.stopBroadcast();

        vm.broadcast(bKey);
        engine.createCascadeCommitment{value: 0.1 ether}(projectB, bBounty, ActionKind.Grant, libMaintainer, expiry);

        vm.broadcast(cKey);
        engine.createCascadeCommitment{value: 0.05 ether}(projectC, cBounty, ActionKind.Grant, libMaintainer, expiry);

        console.log("Seeded 3 projects and %s commitments", engine.commitmentCount());
    }
}
