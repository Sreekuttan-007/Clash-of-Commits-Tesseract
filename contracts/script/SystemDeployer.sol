// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ActionTrampoline} from "../src/ActionTrampoline.sol";
import {BlastRadius} from "../src/BlastRadius.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EscrowVault} from "../src/EscrowVault.sol";
import {EventAdapter} from "../src/EventAdapter.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {MaintainerApprovalCondition} from "../src/conditions/MaintainerApprovalCondition.sol";
import {ReleaseSeverityCondition} from "../src/conditions/ReleaseSeverityCondition.sol";

/// @notice Every contract of a Kascade deployment.
struct System {
    ProjectRegistry registry;
    EscrowVault vault;
    ActionTrampoline trampoline;
    EventAdapter adapter;
    CommitmentEngine engine;
    ReleaseSeverityCondition severity;
    MaintainerApprovalCondition approval;
    BlastRadius blast;
}

/// @notice Deploys and wires the whole system. Shared by the deploy script and the tests so
///         both exercise the same wiring.
/// @dev The caller must be `admin`: binding the engine and allow-listing plugins are admin-only.
abstract contract SystemDeployer {
    function _deploySystem(address admin) internal returns (System memory s) {
        s.registry = new ProjectRegistry(admin);
        s.vault = new EscrowVault(admin);
        s.trampoline = new ActionTrampoline(admin, address(s.vault));
        s.adapter = new EventAdapter(s.registry, admin);
        s.engine = new CommitmentEngine(s.registry, s.vault, s.trampoline, s.adapter, admin);

        s.vault.bindEngine(address(s.engine));
        s.trampoline.bindEngine(address(s.engine));
        s.adapter.bindEngine(s.engine);

        s.severity = new ReleaseSeverityCondition(s.engine, s.adapter, s.registry);
        s.approval = new MaintainerApprovalCondition(s.engine, s.registry);
        s.engine.setConditionAllowed(address(s.severity), true);
        s.engine.setConditionAllowed(address(s.approval), true);
        s.engine.setApprovalCondition(s.approval);

        s.blast = new BlastRadius(s.engine, s.vault);
    }
}
