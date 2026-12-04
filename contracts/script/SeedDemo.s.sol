// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {ActionKind, CreateParams, EventKind, Severity, TriggerKind} from "../src/Types.sol";

/// @notice Seeds the demo ecosystem: acme/lib-a (upstream) and two downstream projects, plus
///         five commitments that form a domino chain and a circuit breaker.
///
///   #  owner  WHEN                         THEN
///   0  B      lib-a release >= Major       1 ETH migration bounty
///   1  C      #0 executes                  0.5 ETH migration bounty
///   2  B      #0 executes                  0.1 ETH grant to the lib-a maintainer
///   3  C      #1 executes                  0.05 ETH grant to the lib-a maintainer
///   4  C      lib-a security advisory      patch bounty (0.12 ETH) funded by paused grants
///
/// @dev Env: DEPLOYER_PRIVATE_KEY, LIB_A_PRIVATE_KEY, PROJECT_B_PRIVATE_KEY, PROJECT_C_PRIVATE_KEY
///      and the deployed contract addresses from deployments/<chainId>.json.
contract SeedDemo is Script {
    uint64 internal constant REPO_LIB_A = 1001;
    uint64 internal constant REPO_PROJECT_B = 1002;
    uint64 internal constant REPO_PROJECT_C = 1003;
    uint40 internal constant LIFETIME = 30 days;

    bytes32 internal constant LIB_A = keccak256("acme/lib-a");
    bytes32 internal constant PROJECT_B = keccak256("acme/project-b");
    bytes32 internal constant PROJECT_C = keccak256("acme/project-c");

    struct Keys {
        uint256 admin;
        uint256 libA;
        uint256 b;
        uint256 c;
    }

    function run() external {
        Keys memory k = Keys({
            admin: vm.envUint("DEPLOYER_PRIVATE_KEY"),
            libA: vm.envUint("LIB_A_PRIVATE_KEY"),
            b: vm.envUint("PROJECT_B_PRIVATE_KEY"),
            c: vm.envUint("PROJECT_C_PRIVATE_KEY")
        });
        string memory json =
            vm.readFile(string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), ".json"));
        ProjectRegistry registry = ProjectRegistry(vm.parseJsonAddress(json, ".registry"));
        CommitmentEngine engine = CommitmentEngine(vm.parseJsonAddress(json, ".engine"));
        address severity = vm.parseJsonAddress(json, ".releaseSeverityCondition");

        _registerGraph(registry, k);
        _createCommitments(engine, severity, k);
        console.log("Seeded 5 commitments");
    }

    function _registerGraph(ProjectRegistry registry, Keys memory k) private {
        vm.startBroadcast(k.admin);
        registry.registerProject(LIB_A, REPO_LIB_A, "acme/lib-a", vm.addr(k.libA));
        registry.registerProject(PROJECT_B, REPO_PROJECT_B, "acme/project-b", vm.addr(k.b));
        registry.registerProject(PROJECT_C, REPO_PROJECT_C, "acme/project-c", vm.addr(k.c));
        vm.stopBroadcast();

        vm.broadcast(k.b);
        registry.declareDependency(PROJECT_B, LIB_A);
        vm.broadcast(k.c);
        registry.declareDependency(PROJECT_C, LIB_A);
    }

    function _createCommitments(CommitmentEngine engine, address severity, Keys memory k) private {
        address libA = vm.addr(k.libA);
        uint40 expiry = uint40(block.timestamp) + LIFETIME;

        vm.startBroadcast(k.b);
        engine.createCommitment{value: 1 ether}(
            _onEvent(PROJECT_B, severity, EventKind.Release, Severity.Major, ActionKind.Bounty, expiry)
        );
        vm.stopBroadcast();

        vm.startBroadcast(k.c);
        engine.createCommitment{value: 0.5 ether}(_onCommitment(PROJECT_C, 0, ActionKind.Bounty, address(0), expiry));
        vm.stopBroadcast();

        vm.startBroadcast(k.b);
        engine.createCommitment{value: 0.1 ether}(_onCommitment(PROJECT_B, 0, ActionKind.Grant, libA, expiry));
        vm.stopBroadcast();

        vm.startBroadcast(k.c);
        engine.createCommitment{value: 0.05 ether}(_onCommitment(PROJECT_C, 1, ActionKind.Grant, libA, expiry));
        CreateParams memory patch =
            _onEvent(PROJECT_C, severity, EventKind.Advisory, Severity.Critical, ActionKind.PatchBounty, expiry);
        patch.reward = 0.12 ether;
        engine.createCommitment(patch);
        vm.stopBroadcast();

        // The upstream maintainer approves the two subscriptions to its events (#0 and #4);
        // project B approves C's subscription to its bounty (#1). The rest were auto-approved.
        vm.startBroadcast(k.libA);
        engine.approveSubscriber(0);
        engine.approveSubscriber(4);
        vm.stopBroadcast();

        vm.broadcast(k.b);
        engine.approveSubscriber(1);
    }

    function _onEvent(
        bytes32 project,
        address severity,
        EventKind kind,
        Severity minSeverity,
        ActionKind action,
        uint40 expiry
    ) private pure returns (CreateParams memory) {
        return CreateParams({
            projectId: project,
            trigger: TriggerKind.UpstreamEvent,
            source: LIB_A,
            condition: severity,
            config: abi.encode(kind, minSeverity),
            action: action,
            payee: bytes32(0),
            beneficiary: address(0),
            hook: address(0),
            expiry: expiry,
            reward: 0
        });
    }

    function _onCommitment(bytes32 project, uint256 parent, ActionKind action, address beneficiary, uint40 expiry)
        private
        pure
        returns (CreateParams memory)
    {
        return CreateParams({
            projectId: project,
            trigger: TriggerKind.CommitmentExecuted,
            source: bytes32(parent),
            condition: address(0),
            config: "",
            action: action,
            payee: action == ActionKind.Grant ? LIB_A : bytes32(0),
            beneficiary: beneficiary,
            hook: address(0),
            expiry: expiry,
            reward: 0
        });
    }
}
