/**
 * Advance the Hardhat local chain's time and mine a new block.
 * Use this when testing so goal deadlines pass and admin can resolve.
 *
 * Prerequisites: "npm run chain" must be running (Hardhat node on localhost:8545).
 *
 * Usage:
 *   npx hardhat run scripts/advance-time.js --network localhost
 *   ADVANCE_SECONDS=480 npx hardhat run scripts/advance-time.js --network localhost
 *
 * Default: advances 300 seconds (5 minutes) if ADVANCE_SECONDS is not set.
 */

const hre = require('hardhat')

const seconds = parseInt(process.env.ADVANCE_SECONDS || '300', 10)
if (!Number.isFinite(seconds) || seconds < 0) {
  console.error('ADVANCE_SECONDS must be a non-negative number (seconds).')
  process.exit(1)
}

async function main() {
  console.log(`Advancing chain time by ${seconds} seconds and mining a block...`)
  await hre.network.provider.send('evm_increaseTime', [seconds])
  await hre.network.provider.send('evm_mine')
  console.log('Done. Refresh your app; goals past their deadline should now show "Mark success/failure".')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
