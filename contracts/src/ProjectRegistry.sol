// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title ProjectRegistry
/// @notice The ecosystem graph: projects, their maintainers and their dependency edges.
/// @dev Registering a project is an admin action (the admin is intended to be a timelocked
///      multisig), so nobody can squat a repository name. Everything else is done by the
///      project's own maintainers.
contract ProjectRegistry is AccessControl {
    struct Project {
        uint64 repoId; // numeric GitHub repository id; stable across renames
        uint32 maintainerCount;
    }

    mapping(bytes32 projectId => Project) private _projects;
    mapping(uint64 repoId => bytes32 projectId) private _projectByRepo;
    mapping(bytes32 projectId => mapping(address account => bool)) private _isMaintainer;
    mapping(bytes32 downstream => mapping(bytes32 upstream => bool)) private _dependsOn;

    event ProjectRegistered(bytes32 indexed projectId, uint64 indexed repoId, string name, address maintainer);
    event MaintainerAdded(bytes32 indexed projectId, address indexed maintainer);
    event MaintainerRemoved(bytes32 indexed projectId, address indexed maintainer);
    event DependencyDeclared(bytes32 indexed downstream, bytes32 indexed upstream);

    error ZeroAddress();
    error InvalidProject();
    error AlreadyRegistered(bytes32 projectId);
    error RepositoryTaken(uint64 repoId);
    error UnknownProject(bytes32 projectId);
    error NotMaintainer(bytes32 projectId, address caller);
    error AlreadyMaintainer(bytes32 projectId, address account);
    error NotAMaintainer(bytes32 projectId, address account);
    error LastMaintainer(bytes32 projectId);
    error SelfDependency(bytes32 projectId);

    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    modifier onlyMaintainer(bytes32 projectId) {
        if (!_isMaintainer[projectId][msg.sender]) revert NotMaintainer(projectId, msg.sender);
        _;
    }

    /// @notice Adds a project to the graph. `name` is only emitted, for UIs.
    function registerProject(bytes32 projectId, uint64 repoId, string calldata name, address maintainer)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (projectId == bytes32(0) || repoId == 0) revert InvalidProject();
        if (maintainer == address(0)) revert ZeroAddress();
        if (_projects[projectId].repoId != 0) revert AlreadyRegistered(projectId);
        if (_projectByRepo[repoId] != bytes32(0)) revert RepositoryTaken(repoId);

        _projects[projectId] = Project({repoId: repoId, maintainerCount: 1});
        _projectByRepo[repoId] = projectId;
        // forge-lint: disable-next-line(missing-events-access-control)
        _isMaintainer[projectId][maintainer] = true;
        emit ProjectRegistered(projectId, repoId, name, maintainer);
    }

    function addMaintainer(bytes32 projectId, address account) external onlyMaintainer(projectId) {
        if (account == address(0)) revert ZeroAddress();
        if (_isMaintainer[projectId][account]) revert AlreadyMaintainer(projectId, account);

        // forge-lint: disable-next-line(missing-events-access-control)
        _isMaintainer[projectId][account] = true;
        ++_projects[projectId].maintainerCount;
        emit MaintainerAdded(projectId, account);
    }

    function removeMaintainer(bytes32 projectId, address account) external onlyMaintainer(projectId) {
        if (!_isMaintainer[projectId][account]) revert NotAMaintainer(projectId, account);
        if (_projects[projectId].maintainerCount == 1) revert LastMaintainer(projectId);

        // forge-lint: disable-next-line(missing-events-access-control)
        _isMaintainer[projectId][account] = false;
        --_projects[projectId].maintainerCount;
        emit MaintainerRemoved(projectId, account);
    }

    /// @notice Declares that `downstream` depends on `upstream`, adding an edge to the graph.
    function declareDependency(bytes32 downstream, bytes32 upstream) external onlyMaintainer(downstream) {
        if (downstream == upstream) revert SelfDependency(downstream);
        if (_projects[upstream].repoId == 0) revert UnknownProject(upstream);

        _dependsOn[downstream][upstream] = true;
        emit DependencyDeclared(downstream, upstream);
    }

    function exists(bytes32 projectId) external view returns (bool) {
        return _projects[projectId].repoId != 0;
    }

    function isMaintainer(bytes32 projectId, address account) external view returns (bool) {
        return _isMaintainer[projectId][account];
    }

    function dependsOn(bytes32 downstream, bytes32 upstream) external view returns (bool) {
        return _dependsOn[downstream][upstream];
    }

    function repoIdOf(bytes32 projectId) external view returns (uint64) {
        return _projects[projectId].repoId;
    }

    /// @notice The project registered for a GitHub repository id, or zero.
    function projectByRepo(uint64 repoId) external view returns (bytes32) {
        return _projectByRepo[repoId];
    }
}
