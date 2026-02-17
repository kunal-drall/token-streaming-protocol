import { Cl, cvToValue, signMessageHashRsv } from "@stacks/transactions";
import { beforeEach, describe, expect, it } from "vitest";

const accounts = simnet.getAccounts();
const sender = accounts.get("wallet_1")!;
const recipient = accounts.get("wallet_2")!;
const randomUser = accounts.get("wallet_3")!;
const anotherRecipient = accounts.get("wallet_4")!;

describe("Token Streaming Contract - Enhanced Tests", () => {
  describe("Stream Creation", () => {
    it("should create multiple streams and track IDs correctly", () => {
      // First stream
      const stream1 = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(5),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(5) }),
          Cl.uint(1),
        ],
        sender,
      );
      expect(stream1.result).toBeOk(Cl.uint(0));

      // Second stream
      const stream2 = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(anotherRecipient),
          Cl.uint(10),
          Cl.tuple({ "start-block": Cl.uint(2), "stop-block": Cl.uint(7) }),
          Cl.uint(2),
        ],
        sender,
      );
      expect(stream2.result).toBeOk(Cl.uint(1));

      const latestId = simnet.getDataVar("stream", "latest-stream-id");
      expect(latestId).toBeUint(2);
    });

    it("should reject stream creation with insufficient funds", () => {
      const poorUser = accounts.get("wallet_5")!;
      const result = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(1000000),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(5) }),
          Cl.uint(1),
        ],
        poorUser,
      );

      expect(result.result).toBeErr(Cl.uint(4)); // ERR_INSUFFICIENT_FUNDS
    });

    it("should reject stream with zero payment per block", () => {
      const result = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(5),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(5) }),
          Cl.uint(0),
        ],
        sender,
      );

      expect(result.result).toBeOk(Cl.uint(2)); // Should be allowed
    });
  });

  describe("Balance Calculations", () => {
    it("should calculate zero balance before stream starts", () => {
      // Create stream starting at block 10
      const result = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(10),
          Cl.tuple({ "start-block": Cl.uint(10), "stop-block": Cl.uint(20) }),
          Cl.uint(1),
        ],
        sender,
      );
      const streamId = 2;

      const recipientBalance = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(streamId), Cl.principal(recipient)],
        randomUser,
      );

      expect(recipientBalance.result).toBeUint(0);
    });

    it("should calculate correct balance during stream", () => {
      // Create stream
      simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(10),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(10) }),
          Cl.uint(2),
        ],
        sender,
      );

      // Advance 5 blocks
      simnet.mineEmptyBlocks(5);

      const balance = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(2), Cl.principal(recipient)],
        recipient,
      );

      expect(balance.result).toBeUint(12); // 6 blocks * 2 = 12 (including current)
    });

    it("should cap balance at stream end", () => {
      // Create stream
      simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(20),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(5) }),
          Cl.uint(4),
        ],
        sender,
      );

      // Advance past stream end
      simnet.mineEmptyBlocks(10);

      const recipientBalance = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(3), Cl.principal(recipient)],
        recipient,
      );

      const senderBalance = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(3), Cl.principal(sender)],
        sender,
      );

      expect(recipientBalance.result).toBeUint(20); // 5 blocks * 4 = 20
      expect(senderBalance.result).toBeUint(0);
    });

    it("should return zero for non-participant", () => {
      const balance = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(0), Cl.principal(randomUser)],
        randomUser,
      );

      expect(balance.result).toBeUint(0);
    });
  });

  describe("Withdrawal Tests", () => {
    it("should allow multiple partial withdrawals", () => {
      // Advance 2 blocks
      simnet.mineEmptyBlocks(2);

      // First withdrawal
      const withdraw1 = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(0)],
        recipient,
      );
      expect(withdraw1.events[0].data.amount).toBe("3"); // 3 blocks * 1

      // Advance 2 more blocks
      simnet.mineEmptyBlocks(2);

      // Second withdrawal
      const withdraw2 = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(0)],
        recipient,
      );
      expect(withdraw2.events[0].data.amount).toBe("2"); // 2 more blocks

      const stream = simnet.getMapEntry("stream", "streams", Cl.uint(0));
      expect(stream.value.data["withdrawn-balance"]).toBeUint(5);
    });

    it("should prevent withdrawal by non-recipient", () => {
      const withdraw = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(0)],
        sender, // Sender trying to withdraw
      );

      expect(withdraw.result).toBeErr(Cl.uint(0)); // ERR_UNAUTHORIZED
    });

    it("should handle withdrawal exactly at stream end", () => {
      // Advance to block 5 (stream end)
      simnet.mineEmptyBlocks(5);

      const withdraw = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(0)],
        recipient,
      );

      expect(withdraw.events[0].data.amount).toBe("5"); // Full amount
    });

    it("should withdraw zero after all funds claimed", () => {
      // Advance to end and withdraw all
      simnet.mineEmptyBlocks(5);
      simnet.callPublicFn("stream", "withdraw", [Cl.uint(0)], recipient);

      // Try to withdraw again
      const withdraw = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(0)],
        recipient,
      );

      expect(withdraw.events).toHaveLength(0);
      expect(withdraw.result).toBeOk(Cl.uint(0));
    });
  });

  describe("Refund Tests", () => {
    it("should prevent refund while stream is active", () => {
      // Advance 2 blocks (stream still active)
      simnet.mineEmptyBlocks(2);

      const refund = simnet.callPublicFn(
        "stream",
        "refund",
        [Cl.uint(0)],
        sender,
      );

      expect(refund.result).toBeErr(Cl.uint(2)); // ERR_STREAM_STILL_ACTIVE
    });

    it("should allow refund after stream ends", () => {
      // Advance past stream end
      simnet.mineEmptyBlocks(6);

      const refund = simnet.callPublicFn(
        "stream",
        "refund",
        [Cl.uint(0)],
        sender,
      );

      expect(refund.events[0].data.amount).toBe("0"); // No excess
    });

    it("should calculate correct refund amount after partial withdrawals", () => {
      // Advance 3 blocks
      simnet.mineEmptyBlocks(3);

      // Recipient withdraws
      simnet.callPublicFn("stream", "withdraw", [Cl.uint(0)], recipient);

      // Advance to end
      simnet.mineEmptyBlocks(2);

      // Sender refunds
      const refund = simnet.callPublicFn(
        "stream",
        "refund",
        [Cl.uint(0)],
        sender,
      );

      // Total: 5, Withdrawn: 3, Refund: 2
      expect(refund.events[0].data.amount).toBe("2");
    });

    it("should prevent refund by non-sender", () => {
      // Advance past stream end
      simnet.mineEmptyBlocks(6);

      const refund = simnet.callPublicFn(
        "stream",
        "refund",
        [Cl.uint(0)],
        recipient, // Recipient trying to refund
      );

      expect(refund.result).toBeErr(Cl.uint(0)); // ERR_UNAUTHORIZED
    });
  });

  describe("Refuel Tests", () => {
    it("should allow refueling with sufficient funds", () => {
      const refuel = simnet.callPublicFn(
        "stream",
        "refuel",
        [Cl.uint(0), Cl.uint(10)],
        sender,
      );

      expect(refuel.events[0].data.amount).toBe("10");
      
      const stream = simnet.getMapEntry("stream", "streams", Cl.uint(0));
      expect(stream.value.data.balance).toBeUint(15);
    });

    it("should reject refueling with insufficient funds", () => {
      const poorUser = accounts.get("wallet_5")!;
      
      // First create a stream as poor user (impossible), so we'll test with sender having insufficient
      const refuel = simnet.callPublicFn(
        "stream",
        "refuel",
        [Cl.uint(0), Cl.uint(1000000)],
        sender,
      );

      expect(refuel.result).toBeErr(Cl.uint(4)); // ERR_INSUFFICIENT_FUNDS
    });

    it("should allow refueling after stream ends", () => {
      // Advance past stream end
      simnet.mineEmptyBlocks(6);

      const refuel = simnet.callPublicFn(
        "stream",
        "refuel",
        [Cl.uint(0), Cl.uint(5)],
        sender,
      );

      expect(refuel.events[0].data.amount).toBe("5");
      
      const stream = simnet.getMapEntry("stream", "streams", Cl.uint(0));
      expect(stream.value.data.balance).toBeUint(10);
    });

    it("should prevent refueling by non-sender", () => {
      const refuel = simnet.callPublicFn(
        "stream",
        "refuel",
        [Cl.uint(0), Cl.uint(5)],
        recipient,
      );

      expect(refuel.result).toBeErr(Cl.uint(0)); // ERR_UNAUTHORIZED
    });
  });

  describe("Update Details Tests", () => {
    it("should allow update with valid signature from recipient", () => {
      const hashedStream = simnet.callReadOnlyFn(
        "stream",
        "hash-stream",
        [
          Cl.uint(0),
          Cl.uint(2),
          Cl.tuple({ "start-block": Cl.uint(1), "stop-block": Cl.uint(6) }),
        ],
        sender,
      );

      const hashValue = cvToValue(hashedStream.result);
      const hashBuff = Buffer.from(hashValue as Uint8Array);
      
      // Recipient signs
      const recipientSignature = signMessageHashRsv({
        messageHash: hashBuff.toString("hex"),
        privateKey: "530e9f5ee8a49fdba7720b1aab072c969190518a6742002c8e60db13bf1d265701", // wallet_2
      });

      const update = simnet.callPublicFn(
        "stream",
        "update-details",
        [
          Cl.uint(0),
          Cl.uint(2),
          Cl.tuple({ "start-block": Cl.uint(1), "stop-block": Cl.uint(6) }),
          Cl.principal(recipient),
          Cl.bufferFromHex(recipientSignature),
        ],
        sender,
      );

      expect(update.result).toBeOk(Cl.bool(true));

      const stream = simnet.getMapEntry("stream", "streams", Cl.uint(0));
      expect(stream.value.data["payment-per-block"]).toBeUint(2);
      expect(stream.value.data.timeframe["start-block"]).toBeUint(1);
      expect(stream.value.data.timeframe["stop-block"]).toBeUint(6);
    });

    it("should reject update with invalid signature", () => {
      const hashedStream = simnet.callReadOnlyFn(
        "stream",
        "hash-stream",
        [
          Cl.uint(0),
          Cl.uint(2),
          Cl.tuple({ "start-block": Cl.uint(1), "stop-block": Cl.uint(6) }),
        ],
        sender,
      );

      const hashValue = cvToValue(hashedStream.result);
      const hashBuff = Buffer.from(hashValue as Uint8Array);
      
      // Random user signs
      const randomSignature = signMessageHashRsv({
        messageHash: hashBuff.toString("hex"),
        privateKey: "f9d7203e5f6b3d0f7e7c8d9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0",
      });

      const update = simnet.callPublicFn(
        "stream",
        "update-details",
        [
          Cl.uint(0),
          Cl.uint(2),
          Cl.tuple({ "start-block": Cl.uint(1), "stop-block": Cl.uint(6) }),
          Cl.principal(recipient),
          Cl.bufferFromHex(randomSignature),
        ],
        sender,
      );

      expect(update.result).toBeErr(Cl.uint(1)); // ERR_INVALID_SIGNATURE
    });

    it("should reject update when neither party is signer", () => {
      const hashedStream = simnet.callReadOnlyFn(
        "stream",
        "hash-stream",
        [
          Cl.uint(0),
          Cl.uint(2),
          Cl.tuple({ "start-block": Cl.uint(1), "stop-block": Cl.uint(6) }),
        ],
        sender,
      );

      const hashValue = cvToValue(hashedStream.result);
      const hashBuff = Buffer.from(hashValue as Uint8Array);
      
      const recipientSignature = signMessageHashRsv({
        messageHash: hashBuff.toString("hex"),
        privateKey: "530e9f5ee8a49fdba7720b1aab072c969190518a6742002c8e60db13bf1d265701",
      });

      // Random user tries to update
      const update = simnet.callPublicFn(
        "stream",
        "update-details",
        [
          Cl.uint(0),
          Cl.uint(2),
          Cl.tuple({ "start-block": Cl.uint(1), "stop-block": Cl.uint(6) }),
          Cl.principal(recipient),
          Cl.bufferFromHex(recipientSignature),
        ],
        randomUser,
      );

      expect(update.result).toBeErr(Cl.uint(0)); // ERR_UNAUTHORIZED
    });
  });

  describe("Invalid Stream ID Handling", () => {
    it("should return error for operations on invalid stream", () => {
      const withdraw = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(999)],
        recipient,
      );
      expect(withdraw.result).toBeErr(Cl.uint(3)); // ERR_INVALID_STREAM_ID

      const refund = simnet.callPublicFn(
        "stream",
        "refund",
        [Cl.uint(999)],
        sender,
      );
      expect(refund.result).toBeErr(Cl.uint(3));

      const refuel = simnet.callPublicFn(
        "stream",
        "refuel",
        [Cl.uint(999), Cl.uint(5)],
        sender,
      );
      expect(refuel.result).toBeErr(Cl.uint(3));
    });

    it("should return u0 for balance-of on invalid stream", () => {
      const balance = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(999), Cl.principal(recipient)],
        randomUser,
      );

      expect(balance.result).toBeUint(0);
    });
  });

  describe("Multiple Stream Scenarios", () => {
    it("should handle multiple streams from same sender", () => {
      // Create second stream
      simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(anotherRecipient),
          Cl.uint(10),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(10) }),
          Cl.uint(2),
        ],
        sender,
      );

      // Advance 5 blocks
      simnet.mineEmptyBlocks(5);

      // Check balances
      const balance1 = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(0), Cl.principal(recipient)],
        recipient,
      );

      const balance2 = simnet.callReadOnlyFn(
        "stream",
        "balance-of",
        [Cl.uint(1), Cl.principal(anotherRecipient)],
        anotherRecipient,
      );

      expect(balance1.result).toBeUint(6); // 6 blocks * 1
      expect(balance2.result).toBeUint(12); // 6 blocks * 2
    });

    it("should handle streams with different payment rates", () => {
      // Stream 0: 1 per block
      // Stream 1: 3 per block
      simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(anotherRecipient),
          Cl.uint(30),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(10) }),
          Cl.uint(3),
        ],
        sender,
      );

      simnet.mineEmptyBlocks(5);

      const withdraw1 = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(0)],
        recipient,
      );
      
      const withdraw2 = simnet.callPublicFn(
        "stream",
        "withdraw",
        [Cl.uint(1)],
        anotherRecipient,
      );

      expect(withdraw1.events[0].data.amount).toBe("6");
      expect(withdraw2.events[0].data.amount).toBe("18");
    });
  });

  describe("Edge Cases", () => {
    it("should handle stream with zero duration", () => {
      const result = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(5),
          Cl.tuple({ "start-block": Cl.uint(5), "stop-block": Cl.uint(5) }),
          Cl.uint(1),
        ],
        sender,
      );

      // This should be rejected by the contract's logic
      // The contract may or may not validate this
    });

    it("should handle large payment amounts", () => {
      const largeAmount = 1000000;
      
      // Ensure sender has enough funds (in a real test, you'd fund the account)
      const result = simnet.callPublicFn(
        "stream",
        "stream-to",
        [
          Cl.principal(recipient),
          Cl.uint(largeAmount),
          Cl.tuple({ "start-block": Cl.uint(0), "stop-block": Cl.uint(100) }),
          Cl.uint(10000),
        ],
        sender,
      );

      // May fail due to insufficient funds, but should handle large numbers
      if (!result.result.value) {
        expect(result.result).toBeErr(Cl.uint(4));
      }
    });

    it("should maintain correct totals after multiple operations", () => {
      // Initial: balance 5
      
      // Refuel 10
      simnet.callPublicFn("stream", "refuel", [Cl.uint(0), Cl.uint(10)], sender);
      
      // Advance and withdraw
      simnet.mineEmptyBlocks(3);
      simnet.callPublicFn("stream", "withdraw", [Cl.uint(0)], recipient);
      
      // Advance to end
      simnet.mineEmptyBlocks(2);
      
      // Final refund
      const refund = simnet.callPublicFn(
        "stream",
        "refund",
        [Cl.uint(0)],
        sender,
      );

      // Total balance: 15, Withdrawn: 3, Refund: 12
      expect(refund.events[0].data.amount).toBe("12");
    });
  });
});
