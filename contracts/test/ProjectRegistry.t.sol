// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";

/// @notice Scenario step 1: the ecosystem graph of an upstream library and two dependents.
contract ProjectRegistryTest is Base {
    function test_GraphConnectsLibraryToBothDownstreamProjects() public view {
        assertTrue(registry.exists(LIB_A));
        assertTrue(registry.dependsOn(PROJECT_B, LIB_A));
        assertTrue(registry.dependsOn(PROJECT_C, LIB_A));
        assertFalse(registry.dependsOn(LIB_A, PROJECT_B), "edges are directed");
        assertEq(registry.projectByRepo(REPO_A), LIB_A);
        assertEq(registry.repoIdOf(LIB_A), REPO_A);
    }

    function test_OnlyAdminRegistersProjects() public {
        vm.expectRevert();
        vm.prank(stranger);
        registry.registerProject(keccak256("evil/fork"), 77, "evil/fork", stranger);
    }

    function test_RevertWhen_ProjectOrRepositoryRegisteredTwice() public {
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.AlreadyRegistered.selector, LIB_A));
        registry.registerProject(LIB_A, 5, "acme/lib-a", libA);

        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.RepositoryTaken.selector, REPO_A));
        registry.registerProject(keccak256("acme/other"), REPO_A, "acme/other", libA);
    }

    function test_RevertWhen_RegisteringInvalidProject() public {
        vm.expectRevert(ProjectRegistry.InvalidProject.selector);
        registry.registerProject(bytes32(0), 5, "x", libA);
        vm.expectRevert(ProjectRegistry.InvalidProject.selector);
        registry.registerProject(keccak256("x"), 0, "x", libA);
        vm.expectRevert(ProjectRegistry.ZeroAddress.selector);
        registry.registerProject(keccak256("x"), 5, "x", address(0));
    }

    function test_MaintainerManagement() public {
        vm.prank(libA);
        registry.addMaintainer(LIB_A, stranger);
        assertTrue(registry.isMaintainer(LIB_A, stranger));

        vm.prank(stranger);
        registry.removeMaintainer(LIB_A, libA);
        assertFalse(registry.isMaintainer(LIB_A, libA));

        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.LastMaintainer.selector, LIB_A));
        vm.prank(stranger);
        registry.removeMaintainer(LIB_A, stranger);
    }

    function test_RevertWhen_NonMaintainerEditsProject() public {
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.NotMaintainer.selector, LIB_A, stranger));
        vm.prank(stranger);
        registry.addMaintainer(LIB_A, stranger);

        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.NotMaintainer.selector, PROJECT_B, stranger));
        vm.prank(stranger);
        registry.declareDependency(PROJECT_B, PROJECT_C);
    }

    function test_RevertWhen_DependencyIsInvalid() public {
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.SelfDependency.selector, PROJECT_B));
        vm.prank(bMaint);
        registry.declareDependency(PROJECT_B, PROJECT_B);

        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.UnknownProject.selector, bytes32(uint256(5))));
        vm.prank(bMaint);
        registry.declareDependency(PROJECT_B, bytes32(uint256(5)));
    }
}
