// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ActionTrampoline
/// @notice Makes the one kind of external call a commitment can request (a grant hook)
///         without handing the engine's authority to untrusted code.
/// @dev The trampoline holds no funds, no roles and no allowances, so the callee sees an
///      unprivileged caller. It adds three guards:
///      1. an explicit gas limit, and a check that enough gas is left for it (63/64 rule),
///         so a caller cannot starve the call into failing and still proceed;
///      2. a cap on the return data copied into memory, so a hostile callee cannot burn
///         gas with a huge return blob;
///      3. a block on calling the engine, the vault or the trampoline itself.
///      Only the engine may call `forward`.
contract ActionTrampoline {
    /// @notice Most return bytes copied back to the caller.
    uint256 public constant MAX_RETURN_BYTES = 256;
    /// @dev Gas kept back for the code after the call: the 63/64 rule leaves the callee
    ///      only 63/64 of what remains, so the check adds this headroom on top.
    uint256 private constant CALL_OVERHEAD = 5_000;

    address public immutable admin;
    address public immutable vault;
    address public engine;

    event EngineBound(address indexed engine);

    error ZeroAddress();
    error NotAdmin();
    error AlreadyBound();
    error NotEngine();
    error ForbiddenTarget(address target);
    error InsufficientGas(uint256 available, uint256 required);

    constructor(address admin_, address vault_) {
        if (admin_ == address(0) || vault_ == address(0)) revert ZeroAddress();
        admin = admin_;
        vault = vault_;
    }

    /// @notice One-time wiring of the engine, needed because the engine takes the trampoline
    ///         in its constructor.
    function bindEngine(address engine_) external {
        if (msg.sender != admin) revert NotAdmin();
        if (engine != address(0)) revert AlreadyBound();
        if (engine_ == address(0)) revert ZeroAddress();
        engine = engine_;
        emit EngineBound(engine_);
    }

    /// @notice Calls `target` with `data`, at most `gasLimit` gas and no value.
    /// @return ok Whether the call succeeded.
    /// @return returnData The first `MAX_RETURN_BYTES` bytes the callee returned.
    function forward(address target, uint256 gasLimit, bytes calldata data)
        external
        returns (bool ok, bytes memory returnData)
    {
        if (msg.sender != engine) revert NotEngine();
        if (target == engine || target == vault || target == address(this)) revert ForbiddenTarget(target);

        uint256 required = (gasLimit * 64) / 63 + CALL_OVERHEAD;
        if (gasleft() < required) revert InsufficientGas(gasleft(), required);

        uint256 cap = MAX_RETURN_BYTES;
        // solhint-disable-next-line no-inline-assembly
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            calldatacopy(ptr, data.offset, data.length)
            ok := call(gasLimit, target, 0, ptr, data.length, 0, 0)

            let size := returndatasize()
            if gt(size, cap) { size := cap }
            returnData := mload(0x40)
            mstore(returnData, size)
            returndatacopy(add(returnData, 0x20), 0, size)
            mstore(0x40, add(add(returnData, 0x20), and(add(size, 31), not(31))))
        }
    }
}
