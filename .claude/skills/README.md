# Agent skills

Instructions that Claude Code loads by itself when a task matches them. Other agents can read the `SKILL.md` files directly.

## Kleros

Three skills copied without changes from [kleros/kleros-skills](https://github.com/kleros/kleros-skills) at commit
`ca74a5f9b2dccb467aaa98f59dfe95eee0ab46c2` (plugin version 2.6.0). They are published at https://skills.kleros.io.
The MIT license of Kleros is in each folder.

| Skill | What it does | Money and keys |
| --- | --- | --- |
| `kleros-ipfs-upload` | Uploads a file to IPFS for a Kleros case | Pays 0.01 USDC on Base mainnet per upload. Its scripts read a private key (`EVM_PRIVATE_KEY`) or Coinbase CDP keys and sign the payment, at most 0.10 USDC each |
| `kleros-v1-create-dispute` | Prepares a case and its evidence on Gnosis or Sepolia | No key. Prints a transaction for a wallet to sign. A case costs the court fee in xDAI |
| `kleros-v1-juror` | Prepares a juror's stake and votes on Gnosis or Sepolia | No key. Prints transactions for a wallet to sign. A stake can be lost |

We use Kleros V1 on Gnosis, so the skills for V2 on Arbitrum and for Curate registries are left out.

Rules for agents:

- Spend money, upload a file or send a transaction only after the wallet's owner approves that exact step.
- Uploads are public and permanent. Never upload keys, personal data or unrevealed forecasts.
- Pay for uploads from a separate wallet that holds a few cents. Never ask for its key in a chat, and never write it in a command or a file in this repository.
- `kleros-v1-create-dispute` opens a case through the Kleros proxy contract, not through `CourtMarket`. For a deal in our
  court market follow `docs/specs/court-market.md`: the case is opened by the contract's own `dispute` function.
- Do not edit the copied files. To update them, read the changes first, copy all three folders again and change the commit above.
