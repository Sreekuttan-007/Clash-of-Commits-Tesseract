// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IdSet
/// @notice A tiny enumerable set of commitment ids with O(1) add and remove.
/// @dev Removal swaps the last element into the hole, so the array never grows past the
///      live size. That keeps every loop over a set bounded by the cap the caller enforces.
library IdSet {
    struct Set {
        uint256[] ids;
        mapping(uint256 id => uint256 positionPlusOne) position;
    }

    function length(Set storage set) internal view returns (uint256) {
        return set.ids.length;
    }

    function contains(Set storage set, uint256 id) internal view returns (bool) {
        return set.position[id] != 0;
    }

    /// @dev Caller must ensure `id` is not already in the set.
    function add(Set storage set, uint256 id) internal {
        set.ids.push(id);
        set.position[id] = set.ids.length;
    }

    /// @return removed False if `id` was not in the set.
    function remove(Set storage set, uint256 id) internal returns (bool removed) {
        uint256 pos = set.position[id];
        if (pos == 0) return false;

        uint256 last = set.ids.length;
        if (pos != last) {
            uint256 moved = set.ids[last - 1];
            set.ids[pos - 1] = moved;
            set.position[moved] = pos;
        }
        set.ids.pop();
        delete set.position[id];
        return true;
    }

    /// @notice A memory copy, safe to iterate while the set changes underneath.
    function values(Set storage set) internal view returns (uint256[] memory) {
        return set.ids;
    }
}
