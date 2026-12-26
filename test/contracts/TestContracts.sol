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

interface IReceiver {
    function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4);
    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external returns (bytes4);
}

/// A collection where there is one of each (ERC-721).
contract TestLanterns {
    string public constant name = "Lanterns";
    mapping(uint256 => address) private owners;
    /// Some collections are bound to whoever got them first.
    mapping(uint256 => bool) public bound;

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);

    function mint(address to, uint256 id) external {
        owners[id] = to;
        emit Transfer(address(0), to, id);
    }

    function bind(uint256 id) external {
        bound[id] = true;
    }

    function ownerOf(uint256 id) external view returns (address) {
        require(owners[id] != address(0), "ERC721: invalid token ID");
        return owners[id];
    }

    function safeTransferFrom(address from, address to, uint256 id) external {
        require(owners[id] == from && msg.sender == from, "ERC721: caller is not token owner or approved");
        require(!bound[id], "Lanterns: this one stays with you");
        owners[id] = to;
        emit Transfer(from, to, id);
        if (to.code.length == 0) return;
        try IReceiver(to).onERC721Received(msg.sender, from, id, "") returns (bytes4 answer) {
            require(answer == IReceiver.onERC721Received.selector, "ERC721: transfer to non ERC721Receiver implementer");
        } catch {
            revert("ERC721: transfer to non ERC721Receiver implementer");
        }
    }
}

/// A collection where there can be many of each (ERC-1155), with errors that are not sentences.
contract TestCoffees {
    string public constant name = "Coffees";
    mapping(address => mapping(uint256 => uint256)) public balanceOf;

    error ERC1155InsufficientBalance(address sender, uint256 balance, uint256 needed, uint256 tokenId);
    error ERC1155InvalidReceiver(address receiver);

    function mint(address to, uint256 id, uint256 value) external {
        balanceOf[to][id] += value;
    }

    function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes calldata data) external {
        require(msg.sender == from);
        uint256 has = balanceOf[from][id];
        if (has < value) revert ERC1155InsufficientBalance(from, has, value, id);
        balanceOf[from][id] = has - value;
        balanceOf[to][id] += value;
        if (to.code.length == 0) return;
        try IReceiver(to).onERC1155Received(msg.sender, from, id, value, data) returns (bytes4 answer) {
            if (answer != IReceiver.onERC1155Received.selector) revert ERC1155InvalidReceiver(to);
        } catch {
            revert ERC1155InvalidReceiver(to);
        }
    }
}

/// Takes every NFT and never gives one back.
contract TestVault {
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return IReceiver.onERC721Received.selector;
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return IReceiver.onERC1155Received.selector;
    }
}

/// Has no way to receive ETH or NFTs.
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
