// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol";

import { Lmsr } from "./libraries/Lmsr.sol";
import { MarketLiquidity } from "./libraries/MarketLiquidity.sol";

/// @notice Binary LMSR prediction markets with shared ETH liquidity cap (70% committed), auto admin, and resolution fees.
contract FitnessBet is ReentrancyGuard {
    uint256 public constant MIN_ADMIN_STAKE = 8 ether;
    uint256 public constant RESOLUTION_WINDOW = 24 hours;

    /// @notice LMSR `b` scales as 0.01 ETH × group size (wei).
    uint256 public constant B_WEI_PER_GROUP_MEMBER = 1e16;

    /// @notice Max absolute move in YES probability (WAD) per buy: 10%.
    uint256 public constant MAX_PRICE_DELTA_WAD = 1e17;

    /// @notice Resolution fee ceiling: 2%.
    uint256 public constant MAX_ADMIN_FEE_BPS = 200;

    enum Outcome {
        Pending,
        Yes,
        No,
        Unclear
    }

    /// @dev Panel vote: 0 = not yet voted, 1 = YES, 2 = NO, 3 = UNCLEAR (matches Outcome for Yes/No/Unclear).
    /// @dev Votes are stored in plain uint8 on-chain; true anonymity would require commit-reveal or off-chain voting with on-chain attestation.
    uint8 private constant VOTE_NONE = 0;

    struct Goal {
        address creator;
        /// @notice Primary resolver slot (same as arbitratorPanel[0]) for ABI compatibility.
        address admin;
        uint256 groupId;
        uint256 qYes;
        uint256 qNo;
        uint256 bWei;
        uint256 liquidityLockWei;
        uint256 marketEthHeld;
        string description;
        uint40 deadline;
        uint40 resolveBy;
        uint16 adminFeeBps;
        bool resolved;
        bool unclearFinalized;
        Outcome outcome;
        /// @notice Five distinct eligible stakers who vote to resolve; votes are public on-chain (no commit-reveal in this version).
        address[5] arbitratorPanel;
    }

    struct Group {
        address owner;
        string name;
        string joinCode;
    }

    uint256 public nextGoalId;
    uint256 public nextGroupId;

    /// @notice Sum of `liquidityLockWei` over markets that have not yet released their lock (includes unclear unwinding).
    uint256 public liquidityCommittedWei;

    mapping(uint256 => Goal) public goals;
    mapping(uint256 => Group) public groups;
    mapping(uint256 => mapping(address => uint256)) public yesShares;
    mapping(uint256 => mapping(address => uint256)) public noShares;
    mapping(uint256 => string) public goalEvidenceUri;

    mapping(uint256 => address[]) private _marketParticipants;
    mapping(uint256 => mapping(address => bool)) private _hasMarketParticipant;

    mapping(address => string) public nicknames;
    mapping(bytes32 => address) public nicknameToAddress;
    mapping(bytes32 => uint256) public groupCodeToId;
    mapping(uint256 => mapping(address => bool)) public isGroupMember;
    mapping(uint256 => address[]) private _groupMembers;
    mapping(address => uint256[]) private _groupsByUser;

    mapping(address => uint256) public adminStake;
    mapping(address => uint256) public adminInterestEarned;
    address[] public eligibleAdmins;
    mapping(address => uint256) private _eligibleIndexPlusOne;

    mapping(address => uint256[]) private _assignedGoals;
    /// @dev Per (goalId, admin) index in `_assignedGoals[admin]` (required when multiple admins share one goal).
    mapping(uint256 => mapping(address => uint256)) private _assignedSlotPlusOne;

    /// @notice Per-goal arbitrator vote (only set after deadline, before tally).
    mapping(uint256 => mapping(address => uint8)) public arbitratorVote;

    event GoalCreated(
        uint256 indexed goalId,
        uint256 indexed groupId,
        address indexed creator,
        address[5] arbitratorPanel,
        string description,
        uint40 deadline,
        uint256 bWei,
        uint256 liquidityLockWei,
        uint16 adminFeeBps
    );
    event ArbitratorVoted(uint256 indexed goalId, address indexed voter, Outcome vote);
    event ResolutionTallied(uint256 indexed goalId, Outcome outcome, uint8 yesVotes, uint8 noVotes, uint8 unclearVotes);
    event YesBought(uint256 indexed goalId, address indexed buyer, uint256 dy, uint256 costWei);
    event NoBought(uint256 indexed goalId, address indexed buyer, uint256 dn, uint256 costWei);
    event YesSold(uint256 indexed goalId, address indexed seller, uint256 dy, uint256 proceedsWei);
    event NoSold(uint256 indexed goalId, address indexed seller, uint256 dn, uint256 proceedsWei);
    event Resolved(uint256 indexed goalId, Outcome outcome, uint256 totalUserPayoutWei, uint256 adminFeeWei);
    event UnclearFinalized(uint256 indexed goalId, address indexed creator, uint256 dustWei);
    event GoalReassigned(uint256 indexed goalId, address indexed oldAdmin, address indexed newAdmin);
    event GoalUnassigned(uint256 indexed goalId, address indexed oldAdmin);
    event TimeoutPenalty(uint256 indexed goalId, address indexed admin, uint256 slashedAmount);
    event GroupCreated(uint256 indexed groupId, address indexed owner, string name, string joinCode);
    event GroupJoined(uint256 indexed groupId, address indexed user);
    event AdminStaked(address indexed admin, uint256 amount, uint256 totalStake);
    event AdminWithdrawn(address indexed admin, uint256 amount, uint256 remainingStake);
    event AdminFeeAccrued(address indexed admin, uint256 feeAmount, uint256 totalStake, uint256 totalInterestEarned);

    error InvalidGoal();
    error InvalidAmount();
    error NotArbitrator();
    error NotAdmin();
    error AdminCannotTrade();
    error GoalNotEnded();
    error GoalAlreadyResolved();
    error TradingClosed();
    error TransferFailed();
    error NicknameTaken();
    error NicknameInvalid();
    error CodeInvalid();
    error CodeTaken();
    error InvalidGroup();
    error NotGroupMember();
    error AlreadyGroupMember();
    error NoEligibleAdmin();
    error ResolutionWindowExpired();
    error ResolutionWindowNotExpired();
    error CommitteeVotingNotOpen();
    error CommitteeVotingEnded();
    error AlreadyVoted();
    error CannotFinalizeYet();
    error InvalidOutcome();
    error TradeTooLarge();
    error InsufficientShares();
    error InsufficientMarketEth();
    error LiquidityCommitmentExceeded();
    error WithdrawWouldBreakLiquidityRule();
    error UnclearNotFinalizable();
    error InvalidFeeBps();
    error InvalidTreasury();

    /// @notice Receiver for LMSR payout rounding dust (wei lost to integer division on pro-rata splits).
    address payable public immutable treasury;

    constructor(address payable treasury_) {
        if (treasury_ == address(0)) revert InvalidTreasury();
        treasury = treasury_;
    }

    function createGroup(string calldata name, string calldata code) external {
        bytes memory nameBytes = bytes(name);
        if (nameBytes.length == 0 || nameBytes.length > 64) revert InvalidGroup();
        bytes memory codeBytes = bytes(code);
        if (codeBytes.length < 3 || codeBytes.length > 16) revert CodeInvalid();

        string memory lowerCode = _toLower(code);
        bytes32 key = keccak256(abi.encodePacked(lowerCode));
        if (groupCodeToId[key] != 0) revert CodeTaken();

        uint256 groupId = ++nextGroupId;
        groups[groupId] = Group({owner: msg.sender, name: name, joinCode: lowerCode});
        groupCodeToId[key] = groupId;

        isGroupMember[groupId][msg.sender] = true;
        _groupMembers[groupId].push(msg.sender);
        _groupsByUser[msg.sender].push(groupId);

        emit GroupCreated(groupId, msg.sender, name, lowerCode);
        emit GroupJoined(groupId, msg.sender);
    }

    function joinGroupByCode(string calldata code) external {
        bytes memory b = bytes(code);
        if (b.length < 3 || b.length > 16) revert CodeInvalid();
        uint256 groupId = groupCodeToId[keccak256(abi.encodePacked(_toLower(code)))];
        if (groupId == 0) revert InvalidGroup();
        if (isGroupMember[groupId][msg.sender]) revert AlreadyGroupMember();

        isGroupMember[groupId][msg.sender] = true;
        _groupMembers[groupId].push(msg.sender);
        _groupsByUser[msg.sender].push(groupId);
        emit GroupJoined(groupId, msg.sender);
    }

    function stakeAsAdmin() external payable nonReentrant {
        if (msg.value == 0) revert InvalidAmount();
        adminStake[msg.sender] += msg.value;
        _syncEligible(msg.sender);
        emit AdminStaked(msg.sender, msg.value, adminStake[msg.sender]);
    }

    function withdrawAdminStake(uint256 amount) external nonReentrant {
        uint256 stake = adminStake[msg.sender];
        if (stake == 0 || amount == 0) revert InvalidAmount();

        bool fullWithdrawal = amount >= stake || (stake - amount) < MIN_ADMIN_STAKE;
        uint256 withdrawAmount = fullWithdrawal ? stake : amount;

        uint256 balBefore = address(this).balance;
        uint256 balAfter = balBefore - withdrawAmount;
        if (MarketLiquidity.maxCommittedAllowed(balAfter) < liquidityCommittedWei) revert WithdrawWouldBreakLiquidityRule();

        if (fullWithdrawal) {
            _reassignUnresolvedGoals(msg.sender);
            adminStake[msg.sender] = 0;
            _syncEligible(msg.sender);
            (bool ok,) = msg.sender.call{value: withdrawAmount}("");
            if (!ok) revert TransferFailed();
            emit AdminWithdrawn(msg.sender, withdrawAmount, 0);
            return;
        }

        adminStake[msg.sender] = stake - withdrawAmount;
        _syncEligible(msg.sender);
        (bool ok2,) = msg.sender.call{value: withdrawAmount}("");
        if (!ok2) revert TransferFailed();
        emit AdminWithdrawn(msg.sender, withdrawAmount, adminStake[msg.sender]);
    }

    function isResolutionPanelMember(uint256 goalId, address who) external view returns (bool) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) return false;
        return _isPanelMember(g, who);
    }

    function _isPanelMember(Goal storage g, address who) internal view returns (bool) {
        for (uint256 i = 0; i < 5; i++) {
            if (g.arbitratorPanel[i] == who) return true;
        }
        return false;
    }

    /// @notice Pick 5 distinct weighted random eligible admins (excluding creator).
    function _pickArbitratorPanel(address creator, uint256 goalId) internal view returns (address[5] memory panel) {
        address[5] memory picked;
        uint256 saltBase = uint256(keccak256(abi.encodePacked(block.prevrandao, block.timestamp, msg.sender, goalId)));

        for (uint256 slot = 0; slot < 5; slot++) {
            uint256 totalWeight = 0;
            uint256 n = eligibleAdmins.length;
            for (uint256 i = 0; i < n; i++) {
                address a = eligibleAdmins[i];
                if (a == creator) continue;
                bool dup = false;
                for (uint256 j = 0; j < slot; j++) {
                    if (picked[j] == a) {
                        dup = true;
                        break;
                    }
                }
                if (dup) continue;
                totalWeight += adminStake[a];
            }
            if (totalWeight == 0) revert NoEligibleAdmin();

            uint256 r = uint256(keccak256(abi.encodePacked(saltBase, slot, picked[0], picked[1], picked[2], picked[3]))) % totalWeight;
            uint256 cursor = 0;
            bool placed = false;
            for (uint256 i2 = 0; i2 < n; i2++) {
                address a2 = eligibleAdmins[i2];
                if (a2 == creator) continue;
                bool dup2 = false;
                for (uint256 j2 = 0; j2 < slot; j2++) {
                    if (picked[j2] == a2) {
                        dup2 = true;
                        break;
                    }
                }
                if (dup2) continue;
                cursor += adminStake[a2];
                if (r < cursor) {
                    picked[slot] = a2;
                    placed = true;
                    break;
                }
            }
            if (!placed) revert NoEligibleAdmin();
        }
        return picked;
    }

    function _pickWeightedAdminExcludingMany(address creator, address[] memory excluded, uint256 salt) internal view returns (address) {
        uint256 totalWeight = 0;
        uint256 n = eligibleAdmins.length;
        for (uint256 i = 0; i < n; i++) {
            address a = eligibleAdmins[i];
            if (a == creator) continue;
            if (_addrInArray(excluded, a)) continue;
            totalWeight += adminStake[a];
        }
        if (totalWeight == 0) return address(0);

        uint256 r = uint256(keccak256(abi.encodePacked(block.prevrandao, block.timestamp, salt, excluded.length))) % totalWeight;
        uint256 cursor = 0;
        for (uint256 j = 0; j < n; j++) {
            address a2 = eligibleAdmins[j];
            if (a2 == creator) continue;
            if (_addrInArray(excluded, a2)) continue;
            cursor += adminStake[a2];
            if (r < cursor) return a2;
        }
        return address(0);
    }

    function _addrInArray(address[] memory arr, address a) internal pure returns (bool) {
        for (uint256 i = 0; i < arr.length; i++) {
            if (arr[i] == a) return true;
        }
        return false;
    }

    /// @notice Replace one panel seat after a member withdraws / becomes ineligible (unresolved goals only).
    function _pickPanelSlotReplacement(address creator, address[5] memory panel, uint256 skipSlot, uint256 salt) internal view returns (address) {
        address[] memory excluded = new address[](6);
        uint256 e = 0;
        excluded[e++] = creator;
        for (uint256 j = 0; j < 5; j++) {
            if (j == skipSlot) continue;
            excluded[e++] = panel[j];
        }
        address[] memory trimmed = new address[](e);
        for (uint256 k = 0; k < e; k++) {
            trimmed[k] = excluded[k];
        }
        return _pickWeightedAdminExcludingMany(creator, trimmed, salt);
    }

    /// @notice Opens an LMSR market; commits `ceil(b ln 2)` against the 70% liquidity cap. Creator sends no ETH.
    function createGoal(
        string calldata description,
        uint256 durationSeconds,
        uint16 adminFeeBps,
        uint256 groupId
    ) external nonReentrant {
        if (adminFeeBps > MAX_ADMIN_FEE_BPS) revert InvalidFeeBps();
        if (groups[groupId].owner == address(0)) revert InvalidGroup();
        if (!isGroupMember[groupId][msg.sender]) revert NotGroupMember();

        uint256 goalId = nextGoalId;
        address[5] memory panel = _pickArbitratorPanel(msg.sender, goalId);

        uint256 bWei = getLmsrBWei(groupId);
        uint256 lockWei = MarketLiquidity.minLockWeiForB(bWei);
        uint256 bal = address(this).balance;
        if (!MarketLiquidity.canCommit(bal, liquidityCommittedWei, lockWei)) revert LiquidityCommitmentExceeded();

        nextGoalId = goalId + 1;
        uint40 deadline = uint40(block.timestamp + durationSeconds);
        uint40 resolveBy = uint40(uint256(deadline) + RESOLUTION_WINDOW);

        liquidityCommittedWei += lockWei;

        goals[goalId] = Goal({
            creator: msg.sender,
            admin: panel[0],
            groupId: groupId,
            qYes: 0,
            qNo: 0,
            bWei: bWei,
            liquidityLockWei: lockWei,
            marketEthHeld: lockWei,
            description: description,
            deadline: deadline,
            resolveBy: resolveBy,
            adminFeeBps: adminFeeBps,
            resolved: false,
            unclearFinalized: false,
            outcome: Outcome.Pending,
            arbitratorPanel: panel
        });

        for (uint256 k = 0; k < 5; k++) {
            _assignGoalToAdmin(goalId, panel[k]);
        }
        emit GoalCreated(goalId, groupId, msg.sender, panel, description, deadline, bWei, lockWei, adminFeeBps);
    }

    function buyYes(uint256 goalId, uint256 dy) external payable nonReentrant {
        if (dy == 0) revert InvalidAmount();
        Goal storage g = goals[goalId];
        _requireTradingOpen(g);

        if (_isPanelMember(g, msg.sender)) revert AdminCannotTrade();
        if (!isGroupMember[g.groupId][msg.sender]) revert NotGroupMember();

        uint256 maxDy = Lmsr.maxBuyYesWithinDelta(g.qYes, g.qNo, g.bWei, MAX_PRICE_DELTA_WAD);
        if (dy > maxDy) revert TradeTooLarge();

        uint256 cost = Lmsr.costBuyYes(g.qYes, g.qNo, g.bWei, dy);
        if (msg.value != cost) revert InvalidAmount();

        g.qYes += dy;
        yesShares[goalId][msg.sender] += dy;
        g.marketEthHeld += msg.value;
        _touchParticipant(goalId, msg.sender);

        emit YesBought(goalId, msg.sender, dy, cost);
    }

    function buyNo(uint256 goalId, uint256 dn) external payable nonReentrant {
        if (dn == 0) revert InvalidAmount();
        Goal storage g = goals[goalId];
        _requireTradingOpen(g);

        if (_isPanelMember(g, msg.sender)) revert AdminCannotTrade();
        if (!isGroupMember[g.groupId][msg.sender]) revert NotGroupMember();

        uint256 maxDn = Lmsr.maxBuyNoWithinDelta(g.qYes, g.qNo, g.bWei, MAX_PRICE_DELTA_WAD);
        if (dn > maxDn) revert TradeTooLarge();

        uint256 cost = Lmsr.costBuyNo(g.qYes, g.qNo, g.bWei, dn);
        if (msg.value != cost) revert InvalidAmount();

        g.qNo += dn;
        noShares[goalId][msg.sender] += dn;
        g.marketEthHeld += msg.value;
        _touchParticipant(goalId, msg.sender);

        emit NoBought(goalId, msg.sender, dn, cost);
    }

    function sellYes(uint256 goalId, uint256 dy) external nonReentrant {
        if (dy == 0) revert InvalidAmount();
        Goal storage g = goals[goalId];
        _requireSellOpen(g);

        uint256 held = yesShares[goalId][msg.sender];
        if (dy > held) revert InsufficientShares();

        uint256 proceeds = Lmsr.proceedsSellYes(g.qYes, g.qNo, g.bWei, dy);
        if (g.marketEthHeld < proceeds) revert InsufficientMarketEth();

        g.qYes -= dy;
        yesShares[goalId][msg.sender] = held - dy;
        g.marketEthHeld -= proceeds;

        (bool ok,) = msg.sender.call{value: proceeds}("");
        if (!ok) revert TransferFailed();

        emit YesSold(goalId, msg.sender, dy, proceeds);
    }

    function sellNo(uint256 goalId, uint256 dn) external nonReentrant {
        if (dn == 0) revert InvalidAmount();
        Goal storage g = goals[goalId];
        _requireSellOpen(g);

        uint256 held = noShares[goalId][msg.sender];
        if (dn > held) revert InsufficientShares();

        uint256 proceeds = Lmsr.proceedsSellNo(g.qYes, g.qNo, g.bWei, dn);
        if (g.marketEthHeld < proceeds) revert InsufficientMarketEth();

        g.qNo -= dn;
        noShares[goalId][msg.sender] = held - dn;
        g.marketEthHeld -= proceeds;

        (bool ok,) = msg.sender.call{value: proceeds}("");
        if (!ok) revert TransferFailed();

        emit NoSold(goalId, msg.sender, dn, proceeds);
    }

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

    function setGoalEvidenceUri(uint256 goalId, string calldata uri) external {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (!isGroupMember[g.groupId][msg.sender]) revert NotGroupMember();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp >= g.deadline) revert TradingClosed();
        goalEvidenceUri[goalId] = uri;
    }

    /// @notice After UNCLEAR resolution, participants unwind via sells until inventory is flat; then creator receives dust.
    function finalizeUnclear(uint256 goalId) external nonReentrant {
        Goal storage g = goals[goalId];
        if (!g.resolved || g.outcome != Outcome.Unclear || g.unclearFinalized) revert UnclearNotFinalizable();
        if (g.qYes != 0 || g.qNo != 0) revert UnclearNotFinalizable();

        g.unclearFinalized = true;
        liquidityCommittedWei -= g.liquidityLockWei;

        uint256 dust = g.marketEthHeld;
        g.marketEthHeld = 0;
        if (dust > 0) {
            (bool ok,) = g.creator.call{value: dust}("");
            if (!ok) revert TransferFailed();
        }

        emit UnclearFinalized(goalId, g.creator, dust);
    }

    function castVote(uint256 goalId, Outcome vote) external nonReentrant {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (!_isPanelMember(g, msg.sender)) revert NotArbitrator();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp < g.deadline) revert CommitteeVotingNotOpen();
        if (block.timestamp > g.resolveBy) revert CommitteeVotingEnded();
        if (vote == Outcome.Pending) revert InvalidOutcome();
        if (arbitratorVote[goalId][msg.sender] != VOTE_NONE) revert AlreadyVoted();

        uint8 encoded = uint8(vote);
        arbitratorVote[goalId][msg.sender] = encoded;
        emit ArbitratorVoted(goalId, msg.sender, vote);

        /// @dev Resolution finalizes only after every panelist has voted (no early close on 3/5).
        if (_allArbitratorsHaveVoted(goalId, g.arbitratorPanel)) {
            _finalizeResolutionByVote(goalId);
        }
    }

    function finalizeResolutionByVote(uint256 goalId) external nonReentrant {
        _finalizeResolutionByVote(goalId);
    }

    function processResolutionTimeout(uint256 goalId) external nonReentrant {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp <= g.resolveBy) revert ResolutionWindowNotExpired();
        _finalizeResolutionByVote(goalId);
    }

    function _allArbitratorsHaveVoted(uint256 goalId, address[5] memory panel) internal view returns (bool) {
        for (uint256 i = 0; i < 5; i++) {
            if (arbitratorVote[goalId][panel[i]] == VOTE_NONE) return false;
        }
        return true;
    }

    function _finalizeResolutionByVote(uint256 goalId) internal {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp < g.deadline) revert GoalNotEnded();

        address[5] memory panel = g.arbitratorPanel;
        bool pastWindow = block.timestamp > g.resolveBy;
        /// @dev Before resolveBy, only a full 5/5 ballot can finalize; after resolveBy, timeout tally treats absentees as UNCLEAR.
        if (!pastWindow && !_allArbitratorsHaveVoted(goalId, panel)) revert CannotFinalizeYet();
        (Outcome tallied, uint8 yesC, uint8 noC, uint8 unclearC) = _tallyOutcome(goalId, panel, pastWindow);
        emit ResolutionTallied(goalId, tallied, yesC, noC, unclearC);

        /// @dev 3+ UNCLEAR (including absent-as-UNCLEAR after deadline) wins the panel; no abstention slashes in that case.
        bool strongUnclearMajority = uint256(unclearC) >= 3 && unclearC >= yesC && unclearC >= noC;

        uint256[5] memory snap;
        for (uint256 i = 0; i < 5; i++) {
            snap[i] = adminStake[panel[i]];
        }

        uint256 feeWei;
        uint256 paidTotal;

        if (tallied == Outcome.Unclear) {
            g.resolved = true;
            g.outcome = Outcome.Unclear;
            feeWei = 0;
            paidTotal = 0;
            emit Resolved(goalId, Outcome.Unclear, 0, 0);
            _removePanelFromAssignments(goalId, g);
            _distributeUnclearMajorityFeesAndSlashes(goalId, g, panel, snap, pastWindow, strongUnclearMajority);
            return;
        }

        if (tallied == Outcome.Yes) {
            (feeWei, paidTotal) = _resolveYesNoFee(goalId, g);
        } else {
            (feeWei, paidTotal) = _resolveNoNoFee(goalId, g);
        }

        _removePanelFromAssignments(goalId, g);

        if (feeWei > 0) {
            if (tallied == Outcome.Yes) {
                _distributeYesWinFees(goalId, panel, snap, feeWei);
            } else {
                _distributeNoWinFees(goalId, panel, snap, feeWei);
            }
        }

        _slashYesNoMajorityLosers(goalId, g, panel, tallied, pastWindow);
    }

    function _tallyOutcome(
        uint256 goalId,
        address[5] memory panel,
        bool treatAbsentAsUnclear
    ) internal view returns (Outcome outcome, uint8 yesC, uint8 noC, uint8 unclearC) {
        for (uint256 i = 0; i < 5; i++) {
            uint8 v = arbitratorVote[goalId][panel[i]];
            if (v == VOTE_NONE) {
                if (treatAbsentAsUnclear) {
                    unclearC++;
                }
                // Before resolveBy, missing votes are not counted; full 5/5 ballot is required to finalize early.
            } else if (v == uint8(Outcome.Yes)) {
                yesC++;
            } else if (v == uint8(Outcome.No)) {
                noC++;
            } else if (v == uint8(Outcome.Unclear)) {
                unclearC++;
            }
        }

        if (yesC >= 3 && yesC > noC && yesC > unclearC) return (Outcome.Yes, yesC, noC, unclearC);
        if (noC >= 3 && noC > yesC && noC > unclearC) return (Outcome.No, yesC, noC, unclearC);
        if (unclearC >= 3 && unclearC >= yesC && unclearC >= noC) return (Outcome.Unclear, yesC, noC, unclearC);
        return (Outcome.Unclear, yesC, noC, unclearC);
    }

    function _distributeFeeProRata(
        uint256 /* goalId */,
        address[5] memory panel,
        uint256[5] memory snap,
        bool[5] memory eligible,
        uint256 totalFee
    ) internal {
        if (totalFee == 0) return;
        uint256 wSum = 0;
        for (uint256 i = 0; i < 5; i++) {
            if (eligible[i]) wSum += snap[i];
        }
        if (wSum == 0) return;

        uint256 allocated = 0;
        uint256 lastIdx = type(uint256).max;
        for (uint256 j = 0; j < 5; j++) {
            if (eligible[j]) lastIdx = j;
        }
        if (lastIdx == type(uint256).max) return;

        for (uint256 k = 0; k < 5; k++) {
            if (!eligible[k]) continue;
            uint256 share = k == lastIdx ? (totalFee - allocated) : (totalFee * snap[k]) / wSum;
            allocated += share;
            if (share > 0) _accrueAdminFee(panel[k], share);
        }
    }

    function _distributeYesWinFees(uint256 goalId, address[5] memory panel, uint256[5] memory snap, uint256 totalFee) internal {
        bool[5] memory eligible;
        for (uint256 i = 0; i < 5; i++) {
            eligible[i] = arbitratorVote[goalId][panel[i]] == uint8(Outcome.Yes);
        }
        _distributeFeeProRata(goalId, panel, snap, eligible, totalFee);
    }

    function _distributeNoWinFees(uint256 goalId, address[5] memory panel, uint256[5] memory snap, uint256 totalFee) internal {
        bool[5] memory eligible;
        for (uint256 i = 0; i < 5; i++) {
            eligible[i] = arbitratorVote[goalId][panel[i]] == uint8(Outcome.No);
        }
        _distributeFeeProRata(goalId, panel, snap, eligible, totalFee);
    }

    function _distributeUnclearMajorityFeesAndSlashes(
        uint256 goalId,
        Goal storage g,
        address[5] memory panel,
        uint256[5] memory snap,
        bool pastWindow,
        bool strongUnclearMajority
    ) internal {
        uint256 feeWei = _committeeUnclearFeeWei(g);
        if (feeWei > g.marketEthHeld) feeWei = g.marketEthHeld;
        if (feeWei > 0) {
            g.marketEthHeld -= feeWei;
            bool[5] memory allElig;
            for (uint256 i = 0; i < 5; i++) {
                allElig[i] = true;
            }
            _distributeFeeProRata(goalId, panel, snap, allElig, feeWei);
        }

        // Default UNCLEAR (no 60% bucket): absentees slashed. Strong UNCLEAR majority: fee shared, no slashes.
        if (strongUnclearMajority) return;

        for (uint256 j = 0; j < 5; j++) {
            uint8 v = arbitratorVote[goalId][panel[j]];
            bool absent = pastWindow && v == VOTE_NONE;
            if (absent) {
                _slashHalfAndMaybeExit(goalId, panel[j]);
            }
        }
    }

    /// @dev Fee basis for committee UNCLEAR outcomes: same bps on the larger of YES/NO inventory (ETH stays solvent via marketEthHeld deduction).
    function _committeeUnclearFeeWei(Goal storage g) internal view returns (uint256) {
        uint256 q = g.qYes >= g.qNo ? g.qYes : g.qNo;
        return (q * uint256(g.adminFeeBps)) / 10000;
    }

    function _slashYesNoMajorityLosers(uint256 goalId, Goal storage /* g */, address[5] memory panel, Outcome tallied, bool pastWindow) internal {
        for (uint256 i = 0; i < 5; i++) {
            uint8 v = arbitratorVote[goalId][panel[i]];
            bool absent = pastWindow && v == VOTE_NONE;
            bool wrong = (tallied == Outcome.Yes && v == uint8(Outcome.No)) || (tallied == Outcome.No && v == uint8(Outcome.Yes));
            if (wrong || absent) {
                _slashHalfAndMaybeExit(goalId, panel[i]);
            }
        }
    }

    function _slashHalfAndMaybeExit(uint256 goalId, address admin_) internal {
        uint256 stake = adminStake[admin_];
        uint256 slash = stake / 2;
        if (slash > 0) {
            adminStake[admin_] = stake - slash;
            emit TimeoutPenalty(goalId, admin_, slash);
        }

        if (adminStake[admin_] < MIN_ADMIN_STAKE) {
            _reassignUnresolvedGoals(admin_);
            uint256 remaining = adminStake[admin_];
            adminStake[admin_] = 0;
            _syncEligible(admin_);
            if (remaining > 0) {
                (bool ok,) = admin_.call{value: remaining}("");
                if (!ok) revert TransferFailed();
                emit AdminWithdrawn(admin_, remaining, 0);
            }
        } else {
            _syncEligible(admin_);
        }
    }

    function previewBuyYes(uint256 goalId, uint256 dy) external view returns (uint256 costWei, uint256 maxDy) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        maxDy = Lmsr.maxBuyYesWithinDelta(g.qYes, g.qNo, g.bWei, MAX_PRICE_DELTA_WAD);
        costWei = dy == 0 ? 0 : Lmsr.costBuyYes(g.qYes, g.qNo, g.bWei, dy);
    }

    function previewBuyNo(uint256 goalId, uint256 dn) external view returns (uint256 costWei, uint256 maxDn) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        maxDn = Lmsr.maxBuyNoWithinDelta(g.qYes, g.qNo, g.bWei, MAX_PRICE_DELTA_WAD);
        costWei = dn == 0 ? 0 : Lmsr.costBuyNo(g.qYes, g.qNo, g.bWei, dn);
    }

    function previewSellYes(uint256 goalId, uint256 dy) external view returns (uint256 proceedsWei) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (dy == 0) return 0;
        proceedsWei = Lmsr.proceedsSellYes(g.qYes, g.qNo, g.bWei, dy);
    }

    function previewSellNo(uint256 goalId, uint256 dn) external view returns (uint256 proceedsWei) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        if (dn == 0) return 0;
        proceedsWei = Lmsr.proceedsSellNo(g.qYes, g.qNo, g.bWei, dn);
    }

    function priceYesWad(uint256 goalId) external view returns (uint256) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        return Lmsr.priceYesWad(g.qYes, g.qNo, g.bWei);
    }

    function getGoal(uint256 goalId) external view returns (Goal memory) {
        return goals[goalId];
    }

    function getGroup(uint256 groupId) external view returns (Group memory) {
        return groups[groupId];
    }

    function getMyGroups(address user) external view returns (uint256[] memory) {
        return _groupsByUser[user];
    }

    function getGroupMembers(uint256 groupId) external view returns (address[] memory) {
        return _groupMembers[groupId];
    }

    /// @notice LMSR `b` for a group: memberCount × 0.01 ETH (wei).
    function getLmsrBWei(uint256 groupId) public view returns (uint256) {
        if (groups[groupId].owner == address(0)) revert InvalidGroup();
        uint256 n = _groupMembers[groupId].length;
        return n * B_WEI_PER_GROUP_MEMBER;
    }

    function getAssignedGoals(address admin) external view returns (uint256[] memory) {
        return _assignedGoals[admin];
    }

    function getEligibleAdmins() external view returns (address[] memory) {
        return eligibleAdmins;
    }

    function getAdminInfo(address admin) external view returns (uint256 stake, uint256 interestEarned, bool eligible) {
        return (adminStake[admin], adminInterestEarned[admin], _eligibleIndexPlusOne[admin] != 0);
    }

    function getParticipants(uint256 goalId) external view returns (address[] memory) {
        return _marketParticipants[goalId];
    }

    /// @notice Largest YES buy under the 10% Δp rule at current inventory.
    function maxBuyYesByDelta(uint256 goalId) external view returns (uint256) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        return Lmsr.maxBuyYesWithinDelta(g.qYes, g.qNo, g.bWei, MAX_PRICE_DELTA_WAD);
    }

    /// @notice Largest NO buy under the 10% Δp rule at current inventory.
    function maxBuyNoByDelta(uint256 goalId) external view returns (uint256) {
        Goal storage g = goals[goalId];
        if (g.creator == address(0)) revert InvalidGoal();
        return Lmsr.maxBuyNoWithinDelta(g.qYes, g.qNo, g.bWei, MAX_PRICE_DELTA_WAD);
    }

    /// @dev Back-compat for tooling that queried pool stakes — returns YES shares only.
    function getBetAmount(uint256 goalId, address user) external view returns (uint256) {
        return yesShares[goalId][user];
    }

    /// @dev Alias for participants list (replaces bettors).
    function getBettors(uint256 goalId) external view returns (address[] memory) {
        return _marketParticipants[goalId];
    }

    function getAddressByNickname(string calldata nickname) external view returns (address) {
        return nicknameToAddress[keccak256(abi.encodePacked(nickname))];
    }

    function getGroupIdByCode(string calldata code) external view returns (uint256) {
        return groupCodeToId[keccak256(abi.encodePacked(_toLower(code)))];
    }

    function _resolveYesNoFee(uint256 goalId, Goal storage g) internal returns (uint256 feeWei, uint256 paidTotal) {
        uint256 qy = g.qYes;
        if (g.marketEthHeld < qy) revert InsufficientMarketEth();

        feeWei = (qy * uint256(g.adminFeeBps)) / 10000;
        uint256 netToHolders = qy - feeWei;

        paidTotal = 0;
        address[] memory parts = _marketParticipants[goalId];
        for (uint256 i = 0; i < parts.length; i++) {
            address a = parts[i];
            uint256 sh = yesShares[goalId][a];
            if (sh == 0) continue;
            uint256 pay = (sh * netToHolders) / qy;
            if (pay > 0) {
                paidTotal += pay;
                (bool ok,) = a.call{value: pay}("");
                if (!ok) revert TransferFailed();
            }
            yesShares[goalId][a] = 0;
        }

        uint256 roundingDust = netToHolders - paidTotal;
        if (roundingDust > 0) {
            (bool okD,) = treasury.call{value: roundingDust}("");
            if (!okD) revert TransferFailed();
            paidTotal += roundingDust;
        }

        g.resolved = true;
        g.outcome = Outcome.Yes;
        g.qYes = 0;
        g.qNo = 0;
        g.marketEthHeld -= qy;
        liquidityCommittedWei -= g.liquidityLockWei;

        emit Resolved(goalId, Outcome.Yes, paidTotal, feeWei);
        return (feeWei, paidTotal);
    }

    function _resolveNoNoFee(uint256 goalId, Goal storage g) internal returns (uint256 feeWei, uint256 paidTotal) {
        uint256 qn = g.qNo;
        if (g.marketEthHeld < qn) revert InsufficientMarketEth();

        feeWei = (qn * uint256(g.adminFeeBps)) / 10000;
        uint256 netToHolders = qn - feeWei;

        paidTotal = 0;
        address[] memory parts = _marketParticipants[goalId];
        for (uint256 i = 0; i < parts.length; i++) {
            address a = parts[i];
            uint256 sh = noShares[goalId][a];
            if (sh == 0) continue;
            uint256 pay = (sh * netToHolders) / qn;
            if (pay > 0) {
                paidTotal += pay;
                (bool ok,) = a.call{value: pay}("");
                if (!ok) revert TransferFailed();
            }
            noShares[goalId][a] = 0;
        }

        uint256 roundingDust = netToHolders - paidTotal;
        if (roundingDust > 0) {
            (bool okD,) = treasury.call{value: roundingDust}("");
            if (!okD) revert TransferFailed();
            paidTotal += roundingDust;
        }

        g.resolved = true;
        g.outcome = Outcome.No;
        g.qYes = 0;
        g.qNo = 0;
        g.marketEthHeld -= qn;
        liquidityCommittedWei -= g.liquidityLockWei;

        emit Resolved(goalId, Outcome.No, paidTotal, feeWei);
        return (feeWei, paidTotal);
    }

    function _requireTradingOpen(Goal storage g) internal view {
        if (g.creator == address(0)) revert InvalidGoal();
        if (g.resolved) revert GoalAlreadyResolved();
        if (block.timestamp >= g.deadline) revert TradingClosed();
    }

    function _requireSellOpen(Goal storage g) internal view {
        if (g.creator == address(0)) revert InvalidGoal();
        if (!g.resolved) {
            if (block.timestamp >= g.deadline) revert TradingClosed();
            return;
        }
        if (g.outcome == Outcome.Unclear && !g.unclearFinalized) return;
        revert GoalAlreadyResolved();
    }

    function _touchParticipant(uint256 goalId, address participant) internal {
        if (!_hasMarketParticipant[goalId][participant]) {
            _hasMarketParticipant[goalId][participant] = true;
            _marketParticipants[goalId].push(participant);
        }
    }

    function _assignGoalToAdmin(uint256 goalId, address admin_) internal {
        uint256 slot = _assignedGoals[admin_].length;
        _assignedGoals[admin_].push(goalId);
        _assignedSlotPlusOne[goalId][admin_] = slot + 1;
    }

    function _removeAssignedGoal(uint256 goalId, address admin_) internal {
        uint256 idxPlusOne = _assignedSlotPlusOne[goalId][admin_];
        if (idxPlusOne == 0) return;
        uint256 idx = idxPlusOne - 1;
        uint256[] storage arr = _assignedGoals[admin_];
        uint256 last = arr.length - 1;
        if (idx != last) {
            uint256 movedGoalId = arr[last];
            arr[idx] = movedGoalId;
            _assignedSlotPlusOne[movedGoalId][admin_] = idx + 1;
        }
        arr.pop();
        delete _assignedSlotPlusOne[goalId][admin_];
    }

    function _removePanelFromAssignments(uint256 goalId, Goal storage g) internal {
        for (uint256 i = 0; i < 5; i++) {
            _removeAssignedGoal(goalId, g.arbitratorPanel[i]);
        }
    }

    function _reassignGoal(uint256 goalId, address oldAdmin) internal {
        Goal storage g = goals[goalId];
        if (g.resolved) {
            _removeAssignedGoal(goalId, oldAdmin);
            return;
        }

        uint256 slot = type(uint256).max;
        for (uint256 i = 0; i < 5; i++) {
            if (g.arbitratorPanel[i] == oldAdmin) {
                slot = i;
                break;
            }
        }
        if (slot == type(uint256).max) {
            return;
        }

        _removeAssignedGoal(goalId, oldAdmin);
        address[5] memory panelMem = g.arbitratorPanel;
        panelMem[slot] = address(0);

        address newAdmin = _pickPanelSlotReplacement(g.creator, panelMem, slot, goalId + uint256(block.timestamp) + slot);
        if (newAdmin == address(0)) {
            g.arbitratorPanel[slot] = address(0);
            if (slot == 0) g.admin = address(0);
            emit GoalUnassigned(goalId, oldAdmin);
            return;
        }
        g.arbitratorPanel[slot] = newAdmin;
        if (slot == 0) g.admin = newAdmin;
        _assignGoalToAdmin(goalId, newAdmin);
        emit GoalReassigned(goalId, oldAdmin, newAdmin);
    }

    function _reassignUnresolvedGoals(address admin_) internal {
        uint256[] memory assigned = _assignedGoals[admin_];
        for (uint256 i = 0; i < assigned.length; i++) {
            _reassignGoal(assigned[i], admin_);
        }
    }

    function _accrueAdminFee(address admin_, uint256 fee) internal {
        if (fee == 0) return;
        adminStake[admin_] += fee;
        adminInterestEarned[admin_] += fee;
        _syncEligible(admin_);
        emit AdminFeeAccrued(admin_, fee, adminStake[admin_], adminInterestEarned[admin_]);
    }

    function _syncEligible(address admin_) internal {
        bool shouldBeEligible = adminStake[admin_] >= MIN_ADMIN_STAKE;
        uint256 idxPlusOne = _eligibleIndexPlusOne[admin_];
        bool isEligible = idxPlusOne != 0;

        if (shouldBeEligible && !isEligible) {
            eligibleAdmins.push(admin_);
            _eligibleIndexPlusOne[admin_] = eligibleAdmins.length;
            return;
        }
        if (!shouldBeEligible && isEligible) {
            uint256 idx = idxPlusOne - 1;
            uint256 last = eligibleAdmins.length - 1;
            if (idx != last) {
                address moved = eligibleAdmins[last];
                eligibleAdmins[idx] = moved;
                _eligibleIndexPlusOne[moved] = idx + 1;
            }
            eligibleAdmins.pop();
            _eligibleIndexPlusOne[admin_] = 0;
        }
    }

    function _toLower(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        for (uint256 i = 0; i < b.length; i++) {
            if (uint8(b[i]) >= 65 && uint8(b[i]) <= 90) b[i] = bytes1(uint8(b[i]) + 32);
        }
        return string(b);
    }

    receive() external payable {}
}
