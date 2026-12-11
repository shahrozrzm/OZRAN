# Squads rehearsal with the owner's wallets (Devnet)

The automated rehearsal (`docs/EVIDENCE.md`, R-5) proved the flow with throwaway keys. This is the same flow run by
the owner with the real signers, still on **Devnet** and still on a **throwaway program**, so no OZRAN program and no
real funds are involved. Nothing here needs a seed phrase or private key to be shared with anyone.

## What you need

- The three signers from `docs/MAINNET_DEPLOYMENT.md` §3a (hardware wallets A, B, C), each with a Solana address.
- About 0.1 Devnet SOL on wallet A (free; ask me to send it from the Devnet deployer, give me only the **address**).

## Steps

1. Open the Squads app and switch it to **Devnet**. If the app does not offer Devnet, stop and tell me: I will change
   `scripts/squads-devnet-rehearsal.ts` so that the three members are your wallets' **addresses** and each approval is
   signed by you on the device.
2. Create a multisig: members A, B, C; threshold **2**; time lock as short as the app allows (for the rehearsal only).
   Write down the multisig address and its vault address.
3. Send me the vault address. I add an "owner" mode to the rehearsal workflow (not built yet) and run it: it deploys the throwaway program and moves
   its upgrade authority to your vault, and writes the new version to a buffer owned by the vault.
4. In the app, create the upgrade proposal (program, buffer, spill = wallet A), approve with **A**, and check that
   it cannot be executed yet.
5. Approve with **B**, wait for the time lock, execute.
6. Tell me; I check on chain that the program now runs v2 and that the authority is still your vault, and record
   the signatures in `docs/EVIDENCE.md`.
7. Optional: practise recovery — with A and B, replace C by a new member (config proposal), then put C back.

## After it works

The Mainnet move (`docs/MAINNET_DEPLOYMENT.md` §3a, step 5) uses the same signers, a **24 h** time lock, and happens
only after the independent audit. It is not part of this rehearsal.
