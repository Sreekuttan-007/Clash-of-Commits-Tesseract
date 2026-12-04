// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title EscrowVault
/// @notice The only contract that holds ETH. It tracks escrow per commitment and pending
///         withdrawals per account. Only the CommitmentEngine may move money between those
///         two ledgers; recipients pull their own funds with `withdraw`.
/// @dev Invariant: `address(this).balance >= totalEscrowed + totalPending`. The engine and
///      the condition plugins hold no funds and no allowances.
contract EscrowVault is ReentrancyGuard {
    /// @notice Account allowed to bind the engine, once.
    address public immutable admin;
    /// @notice The CommitmentEngine; the only caller of the money-moving functions.
    address public engine;

    mapping(uint256 commitmentId => uint256 amount) public escrowOf;
    mapping(address account => uint256 amount) public pendingOf;
    uint256 public totalEscrowed;
    uint256 public totalPending;

    event EngineBound(address indexed engine);
    event Deposited(uint256 indexed commitmentId, uint256 amount);
    event Credited(uint256 indexed commitmentId, address indexed account, uint256 amount);
    event Redirected(uint256 indexed fromId, uint256 indexed toId, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);

    error ZeroAddress();
    error NotAdmin();
    error AlreadyBound();
    error NotEngine();
    error InsufficientEscrow(uint256 commitmentId, uint256 available, uint256 requested);
    error NothingToWithdraw();
    error TransferFailed();

    constructor(address admin_) {
        if (admin_ == address(0)) revert ZeroAddress();
        admin = admin_;
    }

    modifier onlyEngine() {
        if (msg.sender != engine) revert NotEngine();
        _;
    }

    /// @notice One-time wiring of the engine, needed because the engine takes the vault in
    ///         its constructor.
    function bindEngine(address engine_) external {
        if (msg.sender != admin) revert NotAdmin();
        if (engine != address(0)) revert AlreadyBound();
        if (engine_ == address(0)) revert ZeroAddress();
        engine = engine_;
        emit EngineBound(engine_);
    }

    /// @notice Escrows the ETH sent for a commitment.
    function deposit(uint256 commitmentId) external payable onlyEngine {
        escrowOf[commitmentId] += msg.value;
        totalEscrowed += msg.value;
        emit Deposited(commitmentId, msg.value);
    }

    /// @notice Turns escrow into a pending withdrawal for `account`.
    function credit(uint256 commitmentId, address account, uint256 amount) external onlyEngine {
        _takeEscrow(commitmentId, amount);
        totalEscrowed -= amount;
        pendingOf[account] += amount;
        totalPending += amount;
        emit Credited(commitmentId, account, amount);
    }

    /// @notice Moves escrow from one commitment to another (circuit breaker redirect).
    function redirect(uint256 fromId, uint256 toId, uint256 amount) external onlyEngine {
        _takeEscrow(fromId, amount);
        escrowOf[toId] += amount;
        emit Redirected(fromId, toId, amount);
    }

    /// @notice Sends the caller everything credited to them.
    function withdraw() external nonReentrant {
        uint256 amount = pendingOf[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        pendingOf[msg.sender] = 0;
        totalPending -= amount;
        emit Withdrawn(msg.sender, amount);

        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function _takeEscrow(uint256 commitmentId, uint256 amount) private {
        uint256 available = escrowOf[commitmentId];
        if (amount > available) revert InsufficientEscrow(commitmentId, available, amount);
        escrowOf[commitmentId] = available - amount;
    }
}
