// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol"; 

/**
 * @title FitnessBet
 * @author Fitness Bet MVP
 * @notice MVP contract for fitness goals: creator stakes ETH, friends bet against the goal.
 *         Payout is 1:1 (creator risks only what they stand to gain). Admin resolves and gets a fee.
 *
 * MOCKED / MVP:
 *   - Proof of completion is manual: admin marks success/failure (no oracle or health API).
 *   - No AI, no real fitness data integration.
 *
 * LATER IMPROVEMENTS:
 *   - Oracle or attestation for proof of completion.
 *   - ERC20 (e.g. mock USDC) option.
 *   - Configurable admin fee per goal or per group.
 */

contract FitnessBet is ReentrancyGuard {
    // -------------------------------------------------------------------------
    // TYPES
    // -------------------------------------------------------------------------

    /// @notice One fitness goal: creator stakes ETH, friends bet against, admin resolves.
    struct Goal {
        address creator;       // Who set the goal and locked ETH
        address admin;         // Who can resolve; cannot bet; gets fractional payout
        string description;   // e.g. "Run 20 miles in a week"
        uint40 deadline;       // End of goal period (timestamp)
        uint128 maxStake;      // Max ETH (wei) creator locked; also cap on total bets
        uint128 userStake;     // Current ETH (wei) we hold from creator (decreases if they withdraw unused)
        uint128 totalBets;     // Total ETH (wei) bet by friends against this goal
        uint16 adminFeeBps;   // Admin fee in basis points (e.g. 200 = 2%)
        bool resolved;        // True once resolve() has been called
        bool success;         // Meaningful only when resolved: true = creator achieved goal
    }

    // -------------------------------------------------------------------------
    // STATE
    // -------------------------------------------------------------------------

    /// @notice Next goal ID (incremented on each create)
    uint256 public nextGoalId;

    /// @notice goalId => Goal
    mapping(uint256 => Goal) public goals;

    /// @notice goalId => (bettor => amount in wei)
    mapping(uint256 => mapping(address => uint256)) public betAmounts;

    /// @notice goalId => list of bettor addresses (so we can enumerate who has bet; no duplicates)
    mapping(uint256 => address[]) private _bettors;

    /// @notice For a given goal, whether an address has ever placed a bet (used to push to _bettors only once)
    mapping(uint256 => mapping(address => bool)) private _hasBet;

    /// @notice goalId => evidence manifest URI (e.g. URL to JSON with list of file URLs); set by creator before deadline
    mapping(uint256 => string) public goalEvidenceUri;

    /// @notice address => nickname (max 32 bytes); set by user
    mapping(address => string) public nicknames;

    /// @notice keccak256(nickname) => address for lookup; ensures one nickname per address
    mapping(bytes32 => address) public nicknameToAddress;

    /// @notice Unique shareable code (3–16 chars, lowercased) for friend requests
    mapping(address => string) public userCode;
    /// @notice keccak256(lowercase(code)) => address for lookup
    mapping(bytes32 => address) public codeToAddress;

    /// @notice Mutual friendship (both must have accepted)
    mapping(address => mapping(address => bool)) public areFriends;
    /// @notice People who sent me a friend request (I can accept/decline)
    mapping(address => address[]) private _pendingIncoming;
    /// @notice People I sent a request to (pending their accept)
    mapping(address => address[]) private _pendingOutgoing;
    /// @notice For quick lookup: did B send request to A?
    mapping(address => mapping(address => bool)) private _pendingIncomingSet;
    /// @notice My friends list (for enumeration)
    mapping(address => address[]) public friendsList;

    // -------------------------------------------------------------------------
    // EVENTS
    // -------------------------------------------------------------------------

    event GoalCreated(
        uint256 indexed goalId,
        address indexed creator,
        address indexed admin,
        string description,
        uint40 deadline,
        uint128 maxStake,
        uint16 adminFeeBps
    );

    event BetPlaced(uint256 indexed goalId, address indexed bettor, uint256 amount);
    event UnusedStakeWithdrawn(uint256 indexed goalId, address indexed creator, uint256 amount);
    event Resolved(uint256 indexed goalId, bool success, uint256 creatorPayout, uint256 adminPayout);
    event FriendRequestSent(address indexed from, address indexed to);
    event FriendRequestAccepted(address indexed a, address indexed b);
    event FriendRequestDeclined(address indexed from, address indexed to);

    // -------------------------------------------------------------------------
    // ERRORS (developer-friendly revert reasons)
    // -------------------------------------------------------------------------

    error InvalidGoal();
    error InvalidAmount();
    error NotCreator();
    error NotAdmin();
    error AdminCannotBet();
    error CreatorCannotBet();
    error GoalNotEnded();
    error GoalAlreadyResolved();
    error BetsClosed();
    error TotalBetsExceedsMax();
    error InsufficientUserStake();
    error TransferFailed();
    error NicknameTaken();
    error NicknameInvalid();
    error CodeInvalid();
    error CodeTaken();
    error NotFriends();
    error FriendRequestInvalid();

    // -------------------------------------------------------------------------
    // CONSTRUCTOR
    // -------------------------------------------------------------------------

    constructor() {}

    // -------------------------------------------------------------------------
    // EXTERNAL WRITE FUNCTIONS
    // -------------------------------------------------------------------------

    /**
     * @notice Create a new fitness goal. Caller must send maxStake ETH; it is locked until resolution or withdraw.
     * @param description Short text for the goal (e.g. "Run 20 miles in a week").
     * @param durationSeconds How long the goal runs (in seconds); deadline = block.timestamp + durationSeconds.
     * @param maxStake Maximum ETH (in wei) the creator is willing to lose; also caps total friends' bets.
     * @param admin Address that can call resolve() and will receive adminFeeBps. Cannot place bets.
     */
    function createGoal(
        string calldata description,
        uint256 durationSeconds,
        uint128 maxStake,
        address admin,
        uint16 adminFeeBps
    ) external payable nonReentrant {
        if (maxStake == 0 || msg.value != maxStake) revert InvalidAmount();
        if (admin == address(0) || admin == msg.sender) revert InvalidGoal();
        if (adminFeeBps > 1000) revert InvalidGoal(); // cap 10%

        uint256 goalId = nextGoalId++;
        uint40 deadline = uint40(block.timestamp + durationSeconds);

        goals[goalId] = Goal({
            creator: msg.sender,
            admin: admin,
            description: description,
            deadline: deadline,
            maxStake: maxStake,
            userStake: maxStake,
            totalBets: 0,
            adminFeeBps: adminFeeBps,
            resolved: false,
            success: false
        });

        emit GoalCreated(goalId, msg.sender, admin, description, deadline, maxStake, adminFeeBps);
    }

    /**
     * @notice Place a bet against the goal (bet that the creator will fail). Caller must send ETH.
     * @param goalId The goal to bet on.
     * Requirements:
     *   - Goal exists, not resolved, current time < deadline.
     *   - Caller is not the admin (admin cannot bet).
     *   - totalBets + msg.value <= maxStake (so friends know the max bet capacity).
     *   - Contract has enough userStake to cover new totalBets (always true before any withdraw).
     */
    function placeBet(uint256 goalId) external payable nonReentrant {
        if (msg.value == 0) revert InvalidAmount();

        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp >= g.deadline) revert BetsClosed();
        if (msg.sender == g.admin) revert AdminCannotBet();
        if (msg.sender == g.creator) revert CreatorCannotBet();
        if (!areFriends[g.creator][msg.sender]) revert NotFriends();

        uint128 newTotal = g.totalBets + uint128(msg.value);
        if (newTotal > g.maxStake) revert TotalBetsExceedsMax();
        if (newTotal > g.userStake) revert InsufficientUserStake();

        g.totalBets = newTotal;

        // Track bettor and amount (accumulate if same address bets again)
        betAmounts[goalId][msg.sender] += msg.value;
        if (!_hasBet[goalId][msg.sender]) {
            _hasBet[goalId][msg.sender] = true;
            _bettors[goalId].push(msg.sender);
        }

        emit BetPlaced(goalId, msg.sender, msg.value);
    }

    /**
     * @notice Set or change your nickname (unique, 1–32 chars). Used for display; admin is still set by address in createGoal.
     */
    function setNickname(string calldata nickname) external {
        bytes memory b = bytes(nickname);
        if (b.length == 0 || b.length > 32) revert NicknameInvalid();
        bytes32 key = keccak256(abi.encodePacked(nickname));
        address current = nicknameToAddress[key];
        if (current != address(0) && current != msg.sender) revert NicknameTaken();
        if (bytes(nicknames[msg.sender]).length > 0) {
            bytes32 oldKey = keccak256(abi.encodePacked(nicknames[msg.sender]));
            delete nicknameToAddress[oldKey];
        }
        nicknames[msg.sender] = nickname;
        nicknameToAddress[key] = msg.sender;
    }

    /**
     * @notice Set your unique shareable code (3–16 chars, case-insensitive). Used to send friend requests.
     */
    function setCode(string calldata code) external {
        bytes memory b = bytes(code);
        if (b.length < 3 || b.length > 16) revert CodeInvalid();
        string memory lower = _toLower(code);
        bytes32 key = keccak256(abi.encodePacked(lower));
        address current = codeToAddress[key];
        if (current != address(0) && current != msg.sender) revert CodeTaken();
        if (bytes(userCode[msg.sender]).length > 0) {
            bytes32 oldKey = keccak256(abi.encodePacked(_toLower(userCode[msg.sender])));
            delete codeToAddress[oldKey];
        }
        userCode[msg.sender] = lower;
        codeToAddress[key] = msg.sender;
    }

    function _toLower(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        for (uint256 i = 0; i < b.length; i++) {
            if (uint8(b[i]) >= 65 && uint8(b[i]) <= 90) b[i] = bytes1(uint8(b[i]) + 32);
        }
        return string(b);
    }

    /**
     * @notice Send a friend request to the address that has this code.
     */
    function sendFriendRequest(string calldata code) external {
        address to = getAddressByCode(code);
        if (to == address(0) || to == msg.sender) revert FriendRequestInvalid();
        if (areFriends[msg.sender][to]) revert FriendRequestInvalid();
        if (_pendingIncomingSet[to][msg.sender]) revert FriendRequestInvalid();
        if (_isInPendingOutgoing(msg.sender, to)) revert FriendRequestInvalid();
        _pendingIncomingSet[to][msg.sender] = true;
        _pendingIncoming[to].push(msg.sender);
        _pendingOutgoing[msg.sender].push(to);
        emit FriendRequestSent(msg.sender, to);
    }

    function _isInPendingOutgoing(address from, address to) internal view returns (bool) {
        address[] storage arr = _pendingOutgoing[from];
        for (uint256 i = 0; i < arr.length; i++) {
            if (arr[i] == to) return true;
        }
        return false;
    }

    function _removeFromPendingIncoming(address me, address from) internal {
        address[] storage arr = _pendingIncoming[me];
        for (uint256 i = 0; i < arr.length; i++) {
            if (arr[i] == from) {
                arr[i] = arr[arr.length - 1];
                arr.pop();
                break;
            }
        }
        _pendingIncomingSet[me][from] = false;
    }

    function _removeFromPendingOutgoing(address me, address to) internal {
        address[] storage arr = _pendingOutgoing[me];
        for (uint256 i = 0; i < arr.length; i++) {
            if (arr[i] == to) {
                arr[i] = arr[arr.length - 1];
                arr.pop();
                break;
            }
        }
    }

    /**
     * @notice Accept a friend request from the address with this code.
     */
    function acceptFriendRequest(string calldata code) external {
        address from = getAddressByCode(code);
        if (from == address(0) || from == msg.sender) revert FriendRequestInvalid();
        if (!_pendingIncomingSet[msg.sender][from]) revert FriendRequestInvalid();
        _removeFromPendingIncoming(msg.sender, from);
        _removeFromPendingOutgoing(from, msg.sender);
        areFriends[msg.sender][from] = true;
        areFriends[from][msg.sender] = true;
        friendsList[msg.sender].push(from);
        friendsList[from].push(msg.sender);
        emit FriendRequestAccepted(msg.sender, from);
    }

    /**
     * @notice Decline a friend request from the address with this code.
     */
    function declineFriendRequest(string calldata code) external {
        address from = getAddressByCode(code);
        if (from == address(0)) revert FriendRequestInvalid();
        if (!_pendingIncomingSet[msg.sender][from]) revert FriendRequestInvalid();
        _removeFromPendingIncoming(msg.sender, from);
        _removeFromPendingOutgoing(from, msg.sender);
        emit FriendRequestDeclined(msg.sender, from);
    }

    /**
     * @notice Accept a friend request from this address (use when you have the requester address, e.g. from getPendingIncoming).
     */
    function acceptFriendRequestByAddress(address from) external {
        if (from == address(0) || from == msg.sender) revert FriendRequestInvalid();
        if (!_pendingIncomingSet[msg.sender][from]) revert FriendRequestInvalid();
        _removeFromPendingIncoming(msg.sender, from);
        _removeFromPendingOutgoing(from, msg.sender);
        areFriends[msg.sender][from] = true;
        areFriends[from][msg.sender] = true;
        friendsList[msg.sender].push(from);
        friendsList[from].push(msg.sender);
        emit FriendRequestAccepted(msg.sender, from);
    }

    /**
     * @notice Decline a friend request from this address.
     */
    function declineFriendRequestByAddress(address from) external {
        if (from == address(0)) revert FriendRequestInvalid();
        if (!_pendingIncomingSet[msg.sender][from]) revert FriendRequestInvalid();
        _removeFromPendingIncoming(msg.sender, from);
        _removeFromPendingOutgoing(from, msg.sender);
        emit FriendRequestDeclined(msg.sender, from);
    }

    /**
     * @notice Creator sets the evidence URI for a goal (e.g. link to JSON listing uploaded images/videos).
     *         Can only be called by the creator, before the deadline, and before resolution.
     * @param goalId The goal to attach evidence to.
     * @param uri URI pointing to the evidence manifest (e.g. JSON with file URLs).
     */
    function setGoalEvidenceUri(uint256 goalId, string calldata uri) external {
        Goal storage g = goals[goalId];
        if (msg.sender != g.creator) revert NotCreator();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp >= g.deadline) revert BetsClosed();
        goalEvidenceUri[goalId] = uri;
    }

    /**
     * @notice Creator withdraws unused stake (maxStake - totalBets) after the goal period has ended.
     *         This achieves "refund as more people join" in spirit: after deadline, creator can pull
     *         back the amount that is not at risk, so they only have totalBets at risk.
     * @param goalId The goal to withdraw from.
     * Requirements: Caller is creator, goal has ended, not yet resolved.
     */
    function withdrawUnusedStake(uint256 goalId) external nonReentrant {
        Goal storage g = goals[goalId];
        if (msg.sender != g.creator) revert NotCreator();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp < g.deadline) revert GoalNotEnded();

        uint128 unused = g.userStake - g.totalBets;
        if (unused == 0) return;

        g.userStake = g.totalBets;

        (bool ok,) = msg.sender.call{value: unused}("");
        if (!ok) revert TransferFailed();

        emit UnusedStakeWithdrawn(goalId, msg.sender, unused);
    }

    /**
     * @notice Admin marks the goal as success or failure and distributes funds.
     *         Admin receives adminFeeBps of the payout pool; rest goes to creator (if success) or bettors (if fail).
     * @param goalId The goal to resolve.
     * @param success True if creator achieved the goal; false otherwise.
     * Requirements: Caller is admin, goal has ended, not yet resolved.
     */
    function resolve(uint256 goalId, bool success) external nonReentrant {
        Goal storage g = goals[goalId];
        if (msg.sender != g.admin) revert NotAdmin();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp < g.deadline) revert GoalNotEnded();

        g.resolved = true;
        g.success = success;

        uint128 userStake = g.userStake;
        uint128 totalBets = g.totalBets;
        uint16 feeBps = g.adminFeeBps;

        // Total pool to distribute: what we hold from creator + friends' bets
        uint256 pool = userStake + totalBets;
        uint256 adminFee = (pool * feeBps) / 10000;
        uint256 toDistribute = pool - adminFee;

        uint256 creatorPayout;
        uint256 adminPayout;

        if (success) {
            // Creator wins: they get (userStake + totalBets) minus admin fee
            creatorPayout = toDistribute;
            adminPayout = adminFee;
            g.userStake = 0; // we're sending it all out

            if (creatorPayout > 0) {
                (bool ok,) = g.creator.call{value: creatorPayout}("");
                if (!ok) revert TransferFailed();
            }
            if (adminPayout > 0) {
                (bool ok,) = g.admin.call{value: adminPayout}("");
                if (!ok) revert TransferFailed();
            }
        } else {
            // Creator failed: bettors get proportional share of (userStake + their bets back), minus admin share
            adminPayout = adminFee;
            g.userStake = 0;

            if (adminPayout > 0) {
                (bool ok,) = g.admin.call{value: adminPayout}("");
                if (!ok) revert TransferFailed();
            }

            address[] memory bettors = _bettors[goalId];
            for (uint256 i = 0; i < bettors.length; i++) {
                address b = bettors[i];
                uint256 bet = betAmounts[goalId][b];
                if (bet == 0) continue;
                // Proportional share of toDistribute (same ratio as bet/totalBets)
                uint256 payout = (toDistribute * bet) / totalBets;
                if (payout > 0) {
                    (bool ok,) = b.call{value: payout}("");
                    if (!ok) revert TransferFailed();
                }
            }
            creatorPayout = 0; // creator gets nothing on fail
        }

        emit Resolved(goalId, success, creatorPayout, adminPayout);
    }

    // -------------------------------------------------------------------------
    // VIEW FUNCTIONS
    // -------------------------------------------------------------------------

    /**
     * @notice Returns the full Goal struct for a given goalId.
     */
    function getGoal(uint256 goalId) external view returns (Goal memory) {
        return goals[goalId];
    }

    /**
     * @notice Returns the maximum stake (and thus max total bets) for a goal. So friends know the cap.
     */
    function getMaxStake(uint256 goalId) external view returns (uint256) {
        return goals[goalId].maxStake;
    }

    /**
     * @notice Returns how much ETH is still available to bet (maxStake - totalBets).
     */
    function getRemainingBetCapacity(uint256 goalId) external view returns (uint256) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0) || g.resolved) return 0;
        uint256 remaining = g.maxStake - g.totalBets;
        if (g.userStake < g.totalBets) return 0; // should not happen in normal flow
        return remaining;
    }

    /**
     * @notice Returns the list of addresses that have bet on this goal (so UI can show "who has bet").
     */
    function getBettors(uint256 goalId) external view returns (address[] memory) {
        return _bettors[goalId];
    }

    /**
     * @notice Returns the number of bettors (for enumeration / pagination).
     */
    function getBettorCount(uint256 goalId) external view returns (uint256) {
        return _bettors[goalId].length;
    }

    /**
     * @notice Returns the bet amount for a given goal and address.
     */
    function getBetAmount(uint256 goalId, address bettor) external view returns (uint256) {
        return betAmounts[goalId][bettor];
    }

    /**
     * @notice Resolve a nickname to an address (for createGoal admin field).
     */
    function getAddressByNickname(string calldata nickname) external view returns (address) {
        return nicknameToAddress[keccak256(abi.encodePacked(nickname))];
    }

    /**
     * @notice Resolve a user code to an address (for friend requests). Code is case-insensitive.
     */
    function getAddressByCode(string calldata code) public view returns (address) {
        return codeToAddress[keccak256(abi.encodePacked(_toLower(code)))];
    }

    /**
     * @notice List of addresses that sent you a friend request (you can accept/decline).
     */
    function getPendingIncoming(address user) external view returns (address[] memory) {
        return _pendingIncoming[user];
    }

    /**
     * @notice List of addresses you sent a friend request to (pending their accept).
     */
    function getPendingOutgoing(address user) external view returns (address[] memory) {
        return _pendingOutgoing[user];
    }

    /**
     * @notice List of your friends (mutual).
     */
    function getFriendsList(address user) external view returns (address[] memory) {
        return friendsList[user];
    }

    /// @notice Contract can receive ETH (from createGoal and placeBet).
    receive() external payable {}
}
