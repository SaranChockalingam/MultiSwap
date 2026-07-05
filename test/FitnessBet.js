const { ethers } = require('hardhat')
const assert = require('assert')

const OUTCOME_YES = 1
const OUTCOME_NO = 2
const OUTCOME_UNCLEAR = 3

async function createGroupAndJoin(contract, owner, members, code = 'grp001', name = 'Runners') {
  await (await contract.connect(owner).createGroup(name, code)).wait()
  for (const member of members) {
    await (await contract.connect(member).joinGroupByCode(code)).wait()
  }
  return await contract.getGroupIdByCode(code)
}

async function advance(seconds) {
  await ethers.provider.send('evm_increaseTime', [Number(seconds)])
  await ethers.provider.send('evm_mine', [])
}

async function deployFitnessBet() {
  const FitnessBet = await ethers.getContractFactory('FitnessBet')
  const treasury = (await ethers.getSigners())[19].address
  const c = await FitnessBet.deploy(treasury)
  await c.waitForDeployment()
  return c
}

async function buyYes(c, goalId, signer, dy) {
  const r = await c.previewBuyYes(goalId, dy)
  const costWei = r.costWei ?? r[0]
  await (await c.connect(signer).buyYes(goalId, dy, { value: costWei })).wait()
}

async function buyNo(c, goalId, signer, dn) {
  const r = await c.previewBuyNo(goalId, dn)
  const costWei = r.costWei ?? r[0]
  await (await c.connect(signer).buyNo(goalId, dn, { value: costWei })).wait()
}

async function stake8(contract, signer) {
  await (await contract.connect(signer).stakeAsAdmin({ value: ethers.parseEther('8') })).wait()
}

function panelAddrs(goal) {
  const p = goal.arbitratorPanel ?? goal[15]
  assert.ok(Array.isArray(p) && p.length === 5, 'arbitratorPanel')
  return p
}

describe('FitnessBet - LMSR + 5-member resolution panel', function () {
  it('requires five eligible stakers to create a market', async function () {
    const [creator, a1] = await ethers.getSigners()
    const c = await deployFitnessBet()
    await stake8(c, a1)
    await (await c.connect(creator).createGroup('Alpha', 'alpha01')).wait()
    const groupId = await c.getGroupIdByCode('alpha01')
    await assert.rejects(
      c.connect(creator).createGoal('market', 3600, 200, groupId),
      (err) => /NoEligibleAdmin|execution reverted/i.test(String(err?.message || err))
    )
  })

  it('does not resolve until all five panelists have voted (3 YES is not enough alone)', async function () {
    const signers = await ethers.getSigners()
    const [creator, s1, s2, s3, s4, s5, bettor] = signers
    const c = await deployFitnessBet()
    for (const s of [s1, s2, s3, s4, s5]) await stake8(c, s)
    const groupId = await createGroupAndJoin(c, creator, [bettor], 'beta01')
    await (await c.connect(creator).createGoal('yes market', 100, 200, groupId)).wait()
    const goal = await c.getGoal(0n)
    const panel = panelAddrs(goal)
    const dy = 3n * 10n ** 15n
    await buyYes(c, 0n, bettor, dy)
    await advance(101)
    for (let i = 0; i < 3; i++) {
      await (await c.connect(await ethers.getSigner(panel[i])).castVote(0n, OUTCOME_YES)).wait()
    }
    const mid = await c.getGoal(0n)
    assert.equal(mid.resolved, false)
    await assert.rejects(c.connect(creator).finalizeResolutionByVote(0n), (err) =>
      /CannotFinalizeYet|execution reverted/i.test(String(err?.message || err))
    )
  })

  it('resolves YES when all five voted (3 YES, 2 NO) and pays fee pro-rata to YES voters on panel', async function () {
    const signers = await ethers.getSigners()
    const [creator, s1, s2, s3, s4, s5, bettor] = signers
    const c = await deployFitnessBet()
    for (const s of [s1, s2, s3, s4, s5]) await stake8(c, s)
    const groupId = await createGroupAndJoin(c, creator, [bettor], 'beta02')
    await (await c.connect(creator).createGoal('yes market', 100, 200, groupId)).wait()
    const goal = await c.getGoal(0n)
    const panel = panelAddrs(goal)
    const dy = 3n * 10n ** 15n
    await buyYes(c, 0n, bettor, dy)
    await advance(101)
    const qy = (await c.getGoal(0n)).qYes
    const fee = (qy * 200n) / 10000n
    const stakesBefore = await Promise.all(panel.slice(0, 3).map((addr) => c.adminStake(addr)))
    for (let i = 0; i < 3; i++) {
      await (await c.connect(await ethers.getSigner(panel[i])).castVote(0n, OUTCOME_YES)).wait()
    }
    for (let i = 3; i < 5; i++) {
      await (await c.connect(await ethers.getSigner(panel[i])).castVote(0n, OUTCOME_NO)).wait()
    }
    const g3 = await c.getGoal(0n)
    assert.equal(g3.resolved, true)
    assert.equal(Number(g3.outcome), OUTCOME_YES)
    let feeReceived = 0n
    for (let i = 0; i < 3; i++) {
      const after = await c.adminStake(panel[i])
      feeReceived += after - stakesBefore[i]
    }
    assert.equal(feeReceived, fee)
  })

  it('blocks panel members from trading', async function () {
    const signers = await ethers.getSigners()
    const [creator, s1, s2, s3, s4, s5, bettor] = signers
    const c = await deployFitnessBet()
    for (const s of [s1, s2, s3, s4, s5]) await stake8(c, s)
    const groupId = await createGroupAndJoin(c, creator, [bettor], 'gamma01')
    await (await c.connect(creator).createGoal('no market', 60, 200, groupId)).wait()
    const panel = panelAddrs((await c.getGoal(0n)))
    const pm = await ethers.getSigner(panel[0])
    await (await c.connect(pm).joinGroupByCode('gamma01')).wait()
    const dn = 2n * 10n ** 15n
    const r = await c.previewBuyNo(0n, dn)
    const cost = r.costWei ?? r[0]
    await assert.rejects(
      c.connect(pm).buyNo(0n, dn, { value: cost }),
      (err) => /AdminCannotTrade|execution reverted/i.test(String(err?.message || err))
    )
    await buyNo(c, 0n, bettor, dn)
    await advance(61)
    for (let i = 0; i < 3; i++) {
      const a = panel[i]
      await (await c.connect(await ethers.getSigner(a)).castVote(0n, OUTCOME_NO)).wait()
    }
    for (let i = 3; i < 5; i++) {
      await (await c.connect(await ethers.getSigner(panel[i])).castVote(0n, OUTCOME_YES)).wait()
    }
    const goal = await c.getGoal(0n)
    assert.equal(Number(goal.outcome), OUTCOME_NO)
  })

  it('UNCLEAR unwind + finalize after all five voted (3 UNCLEAR, 2 YES)', async function () {
    const signers = await ethers.getSigners()
    const [creator, s1, s2, s3, s4, s5, bettor] = signers
    const c = await deployFitnessBet()
    for (const s of [s1, s2, s3, s4, s5]) await stake8(c, s)
    const groupId = await createGroupAndJoin(c, creator, [bettor], 'delta01')
    await (await c.connect(creator).createGoal('unclear market', 60, 200, groupId)).wait()
    const panel = panelAddrs(await c.getGoal(0n))
    const dy = 3n * 10n ** 15n
    await buyYes(c, 0n, bettor, dy)
    await advance(61)
    for (let i = 0; i < 3; i++) {
      await (await c.connect(await ethers.getSigner(panel[i])).castVote(0n, OUTCOME_UNCLEAR)).wait()
    }
    for (let i = 3; i < 5; i++) {
      await (await c.connect(await ethers.getSigner(panel[i])).castVote(0n, OUTCOME_YES)).wait()
    }
    const held = await c.yesShares(0n, bettor.address)
    assert.equal(held >= dy, true)
    await (await c.connect(bettor).sellYes(0n, held)).wait()
    await (await c.connect(creator).finalizeUnclear(0n)).wait()
    const goal = await c.getGoal(0n)
    assert.equal(Number(goal.outcome), OUTCOME_UNCLEAR)
    assert.equal(goal.unclearFinalized, true)
  })

  it('finalizes UNCLEAR when nobody votes after the window', async function () {
    const signers = await ethers.getSigners()
    const [creator, s1, s2, s3, s4, s5] = signers
    const c = await deployFitnessBet()
    for (const s of [s1, s2, s3, s4, s5]) await stake8(c, s)
    const groupId = await createGroupAndJoin(c, creator, [], 'eps01')
    await (await c.connect(creator).createGoal('timeout market', 20, 200, groupId)).wait()
    await advance(20 + 24 * 3600 + 2)
    await (await c.processResolutionTimeout(0n)).wait()
    const after = await c.getGoal(0n)
    assert.equal(after.resolved, true)
    assert.equal(Number(after.outcome), OUTCOME_UNCLEAR)
  })

  it('allows any group member to set evidence URI before deadline', async function () {
    const [creator, s1, s2, s3, s4, s5, bettor, outsider] = await ethers.getSigners()
    const c = await deployFitnessBet()
    for (const s of [s1, s2, s3, s4, s5]) await stake8(c, s)
    const groupId = await createGroupAndJoin(c, creator, [bettor], 'evid01')
    await (await c.connect(creator).createGoal('evidence market', 3600, 200, groupId)).wait()
    const uri = 'https://example.com/evidence.json'
    await (await c.connect(bettor).setGoalEvidenceUri(0n, uri)).wait()
    assert.equal(await c.goalEvidenceUri(0n), uri)
    await assert.rejects(
      c.connect(outsider).setGoalEvidenceUri(0n, 'https://x.example/y.json'),
      (err) => /NotGroupMember|execution reverted/i.test(String(err?.message || err))
    )
  })

  it('full-withdraws when partial amount would drop stake below minimum', async function () {
    const [, admin] = await ethers.getSigners()
    const c = await deployFitnessBet()
    await (await c.connect(admin).stakeAsAdmin({ value: ethers.parseEther('8.5') })).wait()
    await (await c.connect(admin).withdrawAdminStake(ethers.parseEther('1'))).wait()
    const remaining = await c.adminStake(admin.address)
    assert.equal(remaining, 0n)
  })
})
