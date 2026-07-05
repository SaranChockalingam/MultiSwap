/**
 * Step 3 — On-chain b parameter: B_WEI_PER_GROUP_MEMBER = 1e16; getLmsrBWei = N * 1e16.
 *
 * Run: npx hardhat run scripts/step03-group-b-parameter.js
 */
const hre = require('hardhat')

async function main() {
  const signers = await hre.ethers.getSigners()
  const [, a1, a2, a3] = signers
  const treasury = signers[19].address
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const c = await FitnessBet.deploy(treasury)
  await c.waitForDeployment()
  console.log('FitnessBet:', await c.getAddress())

  const per = await c.B_WEI_PER_GROUP_MEMBER()
  console.log('\n[check] B_WEI_PER_GROUP_MEMBER:', per.toString(), '(expect 1e16)')
  if (per !== 10n ** 16n) throw new Error('constant mismatch')

  const code = `s3${Date.now().toString().slice(-6)}`
  await (await c.connect(a1).createGroup('Step3', code)).wait()
  await (await c.connect(a2).joinGroupByCode(code)).wait()
  await (await c.connect(a3).joinGroupByCode(code)).wait()
  const gid = await c.getGroupIdByCode(code)
  const members = await c.getGroupMembers(gid)
  console.log('[check] group members:', members.length)

  const b = await c.getLmsrBWei(gid)
  const expectB = BigInt(members.length) * per
  console.log('[check] getLmsrBWei:', b.toString(), 'expected:', expectB.toString())
  if (b !== expectB) throw new Error('getLmsrBWei mismatch')

  console.log('\nStep 3 PASSED: group-sized b uses 1e16 wei per member.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
