/**
 * Contract tests: payout math, proportional distribution, success path, access rules.
 * Run: npx hardhat test   or   npm run test:contracts
 */
const { ethers } = require('hardhat')
const assert = require('assert')

/** @param {import('ethers').Contract} contract */
async function beFriends(contract, ownerOfCode, friend, code) {
  await (await contract.connect(ownerOfCode).setCode(code)).wait()
  await (await contract.connect(friend).sendFriendRequest(code)).wait()
  await (await contract.connect(ownerOfCode).acceptFriendRequestByAddress(friend.address)).wait()
}

async function advanceAfterDeadline(durationSeconds) {
  await ethers.provider.send('evm_increaseTime', [Number(durationSeconds) + 1])
  await ethers.provider.send('evm_mine', [])
}

function assertWeiClose(actual, expected, toleranceWei, msg) {
  const diff = actual > expected ? actual - expected : expected - actual
  assert.ok(diff <= toleranceWei, `${msg}: diff ${diff} > tolerance ${toleranceWei}`)
}

/** ETH spent by the tx sender (Hardhat receipts expose gasPrice = effectiveGasPrice). */
function gasCostWei(receipt) {
  const gp = receipt.gasPrice
  assert.ok(gp != null && gp > 0n, 'receipt.gasPrice missing (need effective gas price)')
  return receipt.gasUsed * gp
}

describe('FitnessBet', function () {
  describe('payouts: resolve(false)', function () {
    it('sends correct wei to single bettor and admin (after unused withdraw)', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()

      await beFriends(c, creator, bettor, 'cr001')

      const maxStake = ethers.parseEther('1')
      const bet = ethers.parseEther('0.2')
      const feeBps = 200
      const duration = 3600

      await (
        await c.connect(creator).createGoal('goal', duration, maxStake, admin.address, feeBps, { value: maxStake })
      ).wait()

      await (await c.connect(bettor).placeBet(0n, { value: bet })).wait()

      await advanceAfterDeadline(duration)

      await (await c.connect(creator).withdrawUnusedStake(0n)).wait()

      // After withdraw: userStake == totalBets == bet; pool == 2 * bet (on-chain accounting).
      const pool = bet * 2n
      const adminFee = (pool * BigInt(feeBps)) / 10000n
      const toDistribute = pool - adminFee
      assert.equal(toDistribute, ethers.parseEther('0.392'))

      const bBefore = await ethers.provider.getBalance(bettor.address)
      const aBefore = await ethers.provider.getBalance(admin.address)

      const resolveTx = await c.connect(admin).resolve(0n, false)
      const receipt = await resolveTx.wait()

      const bDelta = (await ethers.provider.getBalance(bettor.address)) - bBefore
      const aDelta = (await ethers.provider.getBalance(admin.address)) - aBefore

      assert.equal(bDelta, toDistribute, 'sole bettor should receive full toDistribute')
      assert.equal(aDelta + gasCostWei(receipt), adminFee, 'admin net + gas equals fee')

      const contractBal = await ethers.provider.getBalance(await c.getAddress())
      assert.ok(contractBal < 10_000n, 'only rounding dust left in contract')
    })

    it('splits proportionally between two bettors (integer division dust stays in contract)', async function () {
      const [creator, admin, b1, b2] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()

      await beFriends(c, creator, b1, 'cr002')
      await (await c.connect(b2).sendFriendRequest('cr002')).wait()
      await (await c.connect(creator).acceptFriendRequestByAddress(b2.address)).wait()

      const maxStake = ethers.parseEther('1')
      const bet1 = ethers.parseEther('0.3')
      const bet2 = ethers.parseEther('0.1')
      const totalBets = bet1 + bet2
      const feeBps = 200
      const duration = 3600

      await (
        await c.connect(creator).createGoal('goal', duration, maxStake, admin.address, feeBps, { value: maxStake })
      ).wait()
      await (await c.connect(b1).placeBet(0n, { value: bet1 })).wait()
      await (await c.connect(b2).placeBet(0n, { value: bet2 })).wait()

      await advanceAfterDeadline(duration)
      await (await c.connect(creator).withdrawUnusedStake(0n)).wait()

      const pool = totalBets * 2n
      const adminFee = (pool * BigInt(feeBps)) / 10000n
      const toDistribute = pool - adminFee

      const p1Expected = (toDistribute * bet1) / totalBets
      const p2Expected = (toDistribute * bet2) / totalBets

      const b1Before = await ethers.provider.getBalance(b1.address)
      const b2Before = await ethers.provider.getBalance(b2.address)
      const admBefore = await ethers.provider.getBalance(admin.address)

      const resolveTx = await c.connect(admin).resolve(0n, false)
      const receipt = await resolveTx.wait()

      const d1 = (await ethers.provider.getBalance(b1.address)) - b1Before
      const d2 = (await ethers.provider.getBalance(b2.address)) - b2Before
      const dAdm = (await ethers.provider.getBalance(admin.address)) - admBefore

      assert.equal(d1, p1Expected)
      assert.equal(d2, p2Expected)
      assert.equal(dAdm + gasCostWei(receipt), adminFee)

      const paid = d1 + d2 + adminFee
      assert.ok(paid <= pool, 'never distribute more than pool')
      const dust = pool - paid
      const contractBal = await ethers.provider.getBalance(await c.getAddress())
      assert.equal(contractBal, dust, 'contract retains only rounding dust')

      assert.ok(dust < ethers.parseEther('0.0001'), 'dust should be tiny')
    })
  })

  describe('payouts: resolve(true)', function () {
    it('creator receives pool minus admin fee when friends have bet', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()
      await beFriends(c, creator, bettor, 'cr003')

      const maxStake = ethers.parseEther('4')
      const bet = ethers.parseEther('1')
      const feeBps = 250
      const duration = 7200

      await (
        await c.connect(creator).createGoal('goal', duration, maxStake, admin.address, feeBps, { value: maxStake })
      ).wait()
      await (await c.connect(bettor).placeBet(0n, { value: bet })).wait()

      await advanceAfterDeadline(duration)

      const pool = maxStake + bet
      const adminFee = (pool * BigInt(feeBps)) / 10000n
      const toDistribute = pool - adminFee

      const crBefore = await ethers.provider.getBalance(creator.address)
      const admBefore = await ethers.provider.getBalance(admin.address)

      const resolveTx = await c.connect(admin).resolve(0n, true)
      const receipt = await resolveTx.wait()

      const crDelta = (await ethers.provider.getBalance(creator.address)) - crBefore
      const admDelta = (await ethers.provider.getBalance(admin.address)) - admBefore

      assert.equal(crDelta, toDistribute)
      assert.equal(admDelta + gasCostWei(receipt), adminFee)

      const contractBal = await ethers.provider.getBalance(await c.getAddress())
      assert.ok(contractBal < 10_000n)
    })

    it('creator receives stake minus fee when there are no bets', async function () {
      const [creator, admin] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()

      const maxStake = ethers.parseEther('2.5')
      const feeBps = 100
      const duration = 60

      await (
        await c.connect(creator).createGoal('solo', duration, maxStake, admin.address, feeBps, { value: maxStake })
      ).wait()
      await advanceAfterDeadline(duration)

      const pool = maxStake
      const adminFee = (pool * BigInt(feeBps)) / 10000n
      const toDistribute = pool - adminFee

      const crBefore = await ethers.provider.getBalance(creator.address)
      const admBefore = await ethers.provider.getBalance(admin.address)
      const resolveTx = await c.connect(admin).resolve(0n, true)
      const receipt = await resolveTx.wait()
      const crDelta = (await ethers.provider.getBalance(creator.address)) - crBefore
      const admDelta = (await ethers.provider.getBalance(admin.address)) - admBefore

      assert.equal(crDelta, toDistribute)
      assert.equal(admDelta + gasCostWei(receipt), adminFee)
    })

    it('after withdraw, success payout uses reduced userStake + bets', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()
      await beFriends(c, creator, bettor, 'cr004')

      const maxStake = ethers.parseEther('10')
      const bet = ethers.parseEther('2')
      const feeBps = 100
      const duration = 120

      await (
        await c.connect(creator).createGoal('goal', duration, maxStake, admin.address, feeBps, { value: maxStake })
      ).wait()
      await (await c.connect(bettor).placeBet(0n, { value: bet })).wait()
      await advanceAfterDeadline(duration)
      await (await c.connect(creator).withdrawUnusedStake(0n)).wait()

      const pool = bet * 2n
      assert.equal(pool, bet + bet, 'after withdraw, userStake equals totalBets')
      const adminFee = (pool * BigInt(feeBps)) / 10000n
      const toDistribute = pool - adminFee

      const crBefore = await ethers.provider.getBalance(creator.address)
      const admBefore = await ethers.provider.getBalance(admin.address)
      const resolveTx = await c.connect(admin).resolve(0n, true)
      const receipt = await resolveTx.wait()
      const crDelta = (await ethers.provider.getBalance(creator.address)) - crBefore
      const admDelta = (await ethers.provider.getBalance(admin.address)) - admBefore

      assert.equal(crDelta, toDistribute)
      assert.equal(admDelta + gasCostWei(receipt), adminFee)
    })
  })

  describe('access & limits', function () {
    it('reverts placeBet when bettor is not friends with creator', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()

      const maxStake = ethers.parseEther('1')
      await (
        await c.connect(creator).createGoal('g', 3600, maxStake, admin.address, 200, { value: maxStake })
      ).wait()

      await assert.rejects(
        c.connect(bettor).placeBet(0n, { value: ethers.parseEther('0.1') }),
        (err) => /NotFriends|execution reverted/i.test(String(err?.message || err))
      )
    })

    it('reverts when admin tries to bet', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()
      await beFriends(c, creator, bettor, 'cr005')

      const maxStake = ethers.parseEther('1')
      await (
        await c.connect(creator).createGoal('g', 3600, maxStake, admin.address, 200, { value: maxStake })
      ).wait()

      await assert.rejects(
        c.connect(admin).placeBet(0n, { value: ethers.parseEther('0.1') }),
        (err) => /AdminCannotBet|execution reverted/i.test(String(err?.message || err))
      )
    })

    it('reverts when creator tries to bet on own goal', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()
      await beFriends(c, creator, bettor, 'cr006')

      const maxStake = ethers.parseEther('1')
      await (
        await c.connect(creator).createGoal('g', 3600, maxStake, admin.address, 200, { value: maxStake })
      ).wait()

      await assert.rejects(
        c.connect(creator).placeBet(0n, { value: ethers.parseEther('0.1') }),
        (err) => /CreatorCannotBet|execution reverted/i.test(String(err?.message || err))
      )
    })

    it('reverts when total bets would exceed maxStake', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()
      await beFriends(c, creator, bettor, 'cr007')

      const maxStake = ethers.parseEther('1')
      await (
        await c.connect(creator).createGoal('g', 3600, maxStake, admin.address, 200, { value: maxStake })
      ).wait()
      await (await c.connect(bettor).placeBet(0n, { value: ethers.parseEther('0.6') })).wait()

      await assert.rejects(
        c.connect(bettor).placeBet(0n, { value: ethers.parseEther('0.5') }),
        (err) => /TotalBetsExceedsMax|execution reverted/i.test(String(err?.message || err))
      )
    })
  })

  describe('conservation (rough)', function () {
    it('participant balance deltas match distributed amounts (fail path, gas excluded)', async function () {
      const [creator, admin, bettor] = await ethers.getSigners()
      const FitnessBet = await ethers.getContractFactory('FitnessBet')
      const c = await FitnessBet.deploy()
      await c.waitForDeployment()
      await beFriends(c, creator, bettor, 'cr008')

      const maxStake = ethers.parseEther('3')
      const bet = ethers.parseEther('1')
      const feeBps = 500
      const duration = 600

      const t0Creator = await ethers.provider.getBalance(creator.address)
      const t0Bettor = await ethers.provider.getBalance(bettor.address)

      await (
        await c.connect(creator).createGoal('g', duration, maxStake, admin.address, feeBps, { value: maxStake })
      ).wait()
      await (await c.connect(bettor).placeBet(0n, { value: bet })).wait()

      const t1Creator = await ethers.provider.getBalance(creator.address)
      const t1Bettor = await ethers.provider.getBalance(bettor.address)

      await advanceAfterDeadline(duration)
      await (await c.connect(creator).withdrawUnusedStake(0n)).wait()
      const t2Creator = await ethers.provider.getBalance(creator.address)

      await (await c.connect(admin).resolve(0n, false)).wait()
      const t3Bettor = await ethers.provider.getBalance(bettor.address)
      const t3Admin = await ethers.provider.getBalance(admin.address)

      const creatorSpentApprox = t0Creator - t1Creator
      assertWeiClose(creatorSpentApprox, maxStake, ethers.parseEther('0.05'), 'createGoal cost ~maxStake + gas')

      const bettorSpentOnBet = t0Bettor - t1Bettor
      assertWeiClose(bettorSpentOnBet, bet, ethers.parseEther('0.05'), 'bettor paid bet + gas')

      const creatorRecoveredWithdraw = t2Creator - t1Creator
      const unused = maxStake - bet
      assert.ok(creatorRecoveredWithdraw >= unused - ethers.parseEther('0.02'), 'creator got unused stake back')

      const bettorNetFromResolve = t3Bettor - t1Bettor
      assert.ok(bettorNetFromResolve > bet, 'bettor net includes winnings')

      const contractBal = await ethers.provider.getBalance(await c.getAddress())
      assert.ok(contractBal < ethers.parseEther('0.0001'))
    })
  })
})
