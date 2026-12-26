// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// Small contracts that show how tokens behave in the wild. For tests only.
/// After a change: npm i --no-save solc@0.8.30 && node test/contracts/build.mjs

/// Works like most stablecoins, including the parts people forget about.
contract TestUSD {
    string public constant name = "USD Coin";
    string public constant symbol = "USDC";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => bool) public blacklisted;
    bool public paused;

    event Transfer(address indexed from, address indexed to, uint256 value);

    function mint(address to, uint256 value) external {
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function burn(address from, uint256 value) external {
        balanceOf[from] -= value;
        emit Transfer(from, address(0), value);
    }

    function setPaused(bool value) external {
        paused = value;
    }

    function setBlacklisted(address account, bool value) external {
        blacklisted[account] = value;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        require(!paused, "Pausable: paused");
        require(!blacklisted[msg.sender] && !blacklisted[to], "Blacklistable: account is blacklisted");
        require(balanceOf[msg.sender] >= value, "ERC20: transfer amount exceeds balance");
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }
}

/// Keeps 5% of every transfer.
contract TestToll {
    string public constant name = "Tollgate";
    string public constant symbol = "TOLL";
    uint8 public constant decimals = 18;
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 value) external {
        balanceOf[to] += value;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value - value / 20;
        return true;
    }
}

/// Returns nothing from transfer. USDT on Ethereum does this.
contract TestSilent {
    string public constant name = "Silent";
    string public constant symbol = "SHH";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 value) external {
        balanceOf[to] += value;
    }

    function transfer(address to, uint256 value) external {
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
    }
}

/// Refuses without a word when the balance is too low. WETH does this.
contract TestWrapper {
    string public constant name = "Wrapper";
    string public constant symbol = "WRAP";
    uint8 public constant decimals = 18;
    mapping(address => uint256) public balanceOf;

    function transfer(address to, uint256 value) external returns (bool) {
        require(balanceOf[msg.sender] >= value);
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        return true;
    }
}

/// Reports success and moves nothing.
contract TestLiar {
    string public constant name = "Liar";
    string public constant symbol = "LIE";
    uint8 public constant decimals = 18;

    function balanceOf(address) external pure returns (uint256) {
        return 1000 ether;
    }

    function transfer(address, uint256) external pure returns (bool) {
        return true;
    }
}

/// Has no way to receive ETH.
contract Stubborn {}

/// An account without a key of its own. It agrees with whatever its owner signs (ERC-1271).
contract TestAccount {
    address private immutable owner = msg.sender;

    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        bytes32 r = bytes32(signature[0:32]);
        bytes32 s = bytes32(signature[32:64]);
        return ecrecover(hash, uint8(signature[64]), r, s) == owner ? this.isValidSignature.selector : bytes4(0);
    }
}
