// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ProjectRegistry
/// @notice Records open-source projects, who maintains them and which upstream
///         projects they depend on. Commitments can only attach to real dependency edges.
contract ProjectRegistry {
    /// @notice Upper bound on declared upstreams, keeping dependency checks cheap.
    uint256 public constant MAX_UPSTREAMS = 8;

    struct Project {
        address maintainer;
        string name;
        bytes32[] upstreams;
    }

    mapping(bytes32 projectId => Project) private _projects;
    bytes32[] private _projectIds;

    event ProjectRegistered(bytes32 indexed projectId, address indexed maintainer, string name, bytes32[] upstreams);
    event MaintainerTransferred(bytes32 indexed projectId, address indexed previous, address indexed next);

    error ProjectExists(bytes32 projectId);
    error UnknownProject(bytes32 projectId);
    error TooManyUpstreams();
    error SelfDependency();
    error NotMaintainer(bytes32 projectId, address caller);
    error ZeroAddress();

    /// @notice Registers a project. The caller becomes its maintainer.
    /// @param name Repository full name, e.g. "acme/lib-a". Its keccak256 hash is the project id.
    /// @param upstreams Ids of already-registered projects this one depends on.
    /// @return projectId The new project's id.
    function registerProject(string calldata name, bytes32[] calldata upstreams) external returns (bytes32 projectId) {
        projectId = keccak256(bytes(name));
        if (_projects[projectId].maintainer != address(0)) revert ProjectExists(projectId);
        if (upstreams.length > MAX_UPSTREAMS) revert TooManyUpstreams();

        for (uint256 i; i < upstreams.length; ++i) {
            if (upstreams[i] == projectId) revert SelfDependency();
            if (!exists(upstreams[i])) revert UnknownProject(upstreams[i]);
        }

        Project storage project = _projects[projectId];
        project.maintainer = msg.sender;
        project.name = name;
        project.upstreams = upstreams;
        _projectIds.push(projectId);

        emit ProjectRegistered(projectId, msg.sender, name, upstreams);
    }

    /// @notice Hands a project to a new maintainer.
    function transferMaintainer(bytes32 projectId, address next) external {
        Project storage project = _projects[projectId];
        if (project.maintainer != msg.sender) revert NotMaintainer(projectId, msg.sender);
        if (next == address(0)) revert ZeroAddress();
        emit MaintainerTransferred(projectId, msg.sender, next);
        project.maintainer = next;
    }

    /// @notice True if `projectId` declared `upstreamId` as a dependency.
    function dependsOn(bytes32 projectId, bytes32 upstreamId) external view returns (bool) {
        bytes32[] storage upstreams = _projects[projectId].upstreams;
        for (uint256 i; i < upstreams.length; ++i) {
            if (upstreams[i] == upstreamId) return true;
        }
        return false;
    }

    /// @notice True if a project with this id has been registered.
    function exists(bytes32 projectId) public view returns (bool) {
        return _projects[projectId].maintainer != address(0);
    }

    /// @notice Current maintainer of a project, or the zero address if unknown.
    function maintainerOf(bytes32 projectId) external view returns (address) {
        return _projects[projectId].maintainer;
    }

    /// @notice Full record of a project.
    function getProject(bytes32 projectId)
        external
        view
        returns (address maintainer, string memory name, bytes32[] memory upstreams)
    {
        Project storage project = _projects[projectId];
        if (project.maintainer == address(0)) revert UnknownProject(projectId);
        return (project.maintainer, project.name, project.upstreams);
    }

    /// @notice Every registered project id, in registration order.
    function allProjectIds() external view returns (bytes32[] memory) {
        return _projectIds;
    }
}
