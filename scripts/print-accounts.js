/**
 * Print the 20 account addresses and private keys that Hardhat uses by default
 * when you run `npm run chain` (hardhat node).
 *
 * These are derived from Hardhat's default mnemonic. Run: node scripts/print-accounts.js
 * Output is also written to scripts/hardhat-accounts.txt
 */

const { HDNodeWallet } = require('ethers')
const fs = require('fs')
const path = require('path')

// Hardhat's default mnemonic (same as when you run "hardhat node")
const MNEMONIC = 'test test test test test test test test test test test junk'

const lines = [
  'Hardhat default 20 accounts (from mnemonic: "test test test test test test test test test test test junk")',
  'Same accounts shown when you run: npm run chain',
  'Each account has 10,000 ETH on the local chain.',
  '',
  '---',
  ''
]

for (let i = 0; i < 20; i++) {
  const wallet = HDNodeWallet.fromPhrase(MNEMONIC, '', `m/44'/60'/0'/0/${i}`)
  const line = `${i + 1}. Address: ${wallet.address}  Private Key: ${wallet.privateKey}`
  lines.push(line)
  console.log(line)
}

const outPath = path.join(__dirname, 'hardhat-accounts.txt')
fs.writeFileSync(outPath, lines.join('\n'), 'utf8')
console.log('')
console.log('Written to:', outPath)
