# Token Streaming Protocol

This repository contains a Clarinet project that implements a token-streaming protocol in Clarity and an accompanying Vitest-based test suite.

## Project Layout

- `stacks-token-streaming/` – Clarinet project root
  - `contracts/stream.clar` – main Clarity contract
  - `tests/stream.test.ts` – Vitest suite exercising the contract
  - `settings/` – Clarinet network configuration (mnemonics ignored via `.gitignore`)
  - `deployments/` – auto-generated deployment plans

## Working With The Project

```bash
cd stacks-token-streaming
# install dependencies the first time
npm install
# run the full Vitest suite
npm test
```

## Deployment

1. Add your Testnet mnemonic to `settings/Testnet.toml` under `accounts.deployer` (the file remains untracked).
2. Generate a deployment plan:
	```bash
	clarinet deployments generate --testnet --low-cost
	```
3. Publish the contract:
	```bash
	clarinet deployment apply -p deployments/default.testnet-plan.yaml
	```

### Latest Deployment

- Network: Stacks Testnet
- Contract principal: `STWAYZFA113ZTRNDSD3A51WYY90S5MCTWN7M2G4G.stream`
- Deployment command: `clarinet deployment apply -p deployments/default.testnet-plan.yaml`

> If you rerun the deployment, ensure the deployer wallet still holds enough STX to cover the quoted fee (≈0.663 STX). Otherwise the node will reject the transaction with `NotEnoughFunds`.

Use https://explorer.hiro.so/testnet to inspect the transaction and interact with the deployed contract.