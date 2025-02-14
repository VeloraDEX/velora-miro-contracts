import {
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { TimeLockedERC20__factory } from '../typechain-types';

describe('TimeLockedERC20', function () {
  const testTokenName = 'Test Token';
  const testTokenSymbol = 'TEST';
  const timeLockedTokenName = 'TimeLocked Token';
  const timeLockedTokenSymbol = 'TL';
  const testTokenAmountToMint = 1_000_000n * 10n ** 18n;
  const amountToDeposit = 100n * 10n ** 18n;

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 24 * 60 * 60; // 1 day
  const maxTimeLockDuration = timeLockDuration * 2;

  async function deployAndMintTestTokenFixture() {
    const [deployer, holder] = await ethers.getSigners();

    const token = await ethers.deployContract('MintableERC20', [
      testTokenName,
      testTokenSymbol,
    ]);

    await token.mint(holder.address, testTokenAmountToMint);

    expect(await token.balanceOf(holder.address)).to.equal(
      testTokenAmountToMint,
    );

    return { token, holder, deployer };
  }

  async function deployTokenAndTimeLockFixture() {
    const { token, holder, deployer } = await loadFixture(
      deployAndMintTestTokenFixture,
    );

    const timeLock = await ethers.deployContract('TimeLockedERC20', [
      timeLockedTokenName,
      timeLockedTokenSymbol,
      token,
      timeLockDuration,
      minTimeLockDuration,
      maxTimeLockDuration,
      deployer,
    ]);

    return { token, timeLock, holder, deployer };
  }

  async function deployTimelockAndDepositFixture() {
    const { token, timeLock, holder, deployer } = await loadFixture(
      deployTokenAndTimeLockFixture,
    );

    await token.connect(holder).approve(timeLock, amountToDeposit);
    await timeLock.connect(holder).deposit(amountToDeposit, holder);

    return { token, timeLock, depositor: holder, deployer };
  }

  describe('Deployment', () => {
    describe('Valid deployment params', () => {
      it('should deploy with correct params', async () => {
        const { token, timeLock } = await loadFixture(
          deployTokenAndTimeLockFixture,
        );

        expect(await timeLock.ASSET()).to.equal(await token.getAddress());
        expect(await timeLock.timeLockDuration()).to.equal(timeLockDuration);
        expect(await timeLock.MIN_TIME_LOCK_DURATION()).to.equal(
          minTimeLockDuration,
        );
        expect(await timeLock.MAX_TIME_LOCK_DURATION()).to.equal(
          maxTimeLockDuration,
        );
      });
    });

    describe('Invalid deployment params', () => {
      it('should revert if `timeLockDuration` > `maxTimeLockDuration`', async () => {
        const { token, deployer } = await loadFixture(
          deployTokenAndTimeLockFixture,
        );

        await expect(
          ethers.deployContract('TimeLockedERC20', [
            timeLockedTokenName,
            timeLockedTokenSymbol,
            token,
            maxTimeLockDuration * 2, // duration > than maxTimeLockDuration
            minTimeLockDuration,
            maxTimeLockDuration,
            deployer,
          ]),
        ).to.revertedWithCustomError(
          { interface: TimeLockedERC20__factory.createInterface() },
          'TimelockOutOfRange',
        );
      });

      it('should revert if `timeLockDuration` < `minTimeLockDuration`', async () => {
        const { token, deployer } = await loadFixture(
          deployTokenAndTimeLockFixture,
        );

        await expect(
          ethers.deployContract('TimeLockedERC20', [
            timeLockedTokenName,
            timeLockedTokenSymbol,
            token,
            timeLockDuration, // duration < than minTimeLockDuration
            timeLockDuration + 1,
            maxTimeLockDuration,
            deployer,
          ]),
        ).to.revertedWithCustomError(
          { interface: TimeLockedERC20__factory.createInterface() },
          'TimelockOutOfRange',
        );
      });
    });
  });

  describe('Deposit', () => {
    it('should deposit with `deposit`', async () => {
      const { token, timeLock, holder } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      await token.connect(holder).approve(timeLock, amountToDeposit);

      await expect(
        timeLock.connect(holder).deposit(amountToDeposit, holder),
      ).to.emit(timeLock, 'Deposited');

      expect(await timeLock.balanceOf(holder)).to.equal(amountToDeposit);
    });

    it('should deposit with `deposit` and `beneficiary` set to zero address', async () => {
      const { token, timeLock, holder } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      await token.connect(holder).approve(timeLock, amountToDeposit);

      await expect(
        timeLock.connect(holder).deposit(amountToDeposit, ethers.ZeroAddress),
      ).to.emit(timeLock, 'Deposited');

      expect(await timeLock.balanceOf(holder)).to.equal(amountToDeposit);
    });

    it('should deposit with `depositWithPermit`', async () => {
      const { token, timeLock, holder } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      const permit = {
        owner: holder.address,
        spender: await timeLock.getAddress(),
        value: amountToDeposit,
        deadline: Date.now(),
        nonce: 0,
      };

      const { chainId } = await ethers.provider.getNetwork();

      const sig = await holder.signTypedData(
        {
          name: testTokenName,
          version: '1',
          chainId,
          verifyingContract: await token.getAddress(),
        },
        {
          Permit: [
            { name: 'owner', type: 'address' },
            { name: 'spender', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'nonce', type: 'uint256' },
            { name: 'deadline', type: 'uint256' },
          ],
        },
        permit,
      );

      const signature = ethers.Signature.from(sig);

      const permitData = ethers.AbiCoder.defaultAbiCoder().encode(
        [
          'address',
          'address',
          'uint256',
          'uint256',
          'uint8',
          'bytes32',
          'bytes32',
        ],
        [
          permit.owner,
          permit.spender,
          permit.value,
          permit.deadline,
          signature.v,
          signature.r,
          signature.s,
        ],
      );

      await expect(
        timeLock
          .connect(holder)
          .depositWithPermit(amountToDeposit, holder, permitData),
      ).to.emit(timeLock, 'Deposited');

      expect(await timeLock.balanceOf(holder)).to.equal(amountToDeposit);
    });

    it('should deposit with `depositWithPermit`  and `beneficiary` set to zero address', async () => {
      const { token, timeLock, holder } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      const permit = {
        owner: holder.address,
        spender: await timeLock.getAddress(),
        value: amountToDeposit,
        deadline: Date.now(),
        nonce: 0,
      };

      const { chainId } = await ethers.provider.getNetwork();

      const sig = await holder.signTypedData(
        {
          name: testTokenName,
          version: '1',
          chainId,
          verifyingContract: await token.getAddress(),
        },
        {
          Permit: [
            { name: 'owner', type: 'address' },
            { name: 'spender', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'nonce', type: 'uint256' },
            { name: 'deadline', type: 'uint256' },
          ],
        },
        permit,
      );

      const signature = ethers.Signature.from(sig);

      const permitData = ethers.AbiCoder.defaultAbiCoder().encode(
        [
          'address',
          'address',
          'uint256',
          'uint256',
          'uint8',
          'bytes32',
          'bytes32',
        ],
        [
          permit.owner,
          permit.spender,
          permit.value,
          permit.deadline,
          signature.v,
          signature.r,
          signature.s,
        ],
      );

      await expect(
        timeLock
          .connect(holder)
          .depositWithPermit(amountToDeposit, ethers.ZeroAddress, permitData),
      ).to.emit(timeLock, 'Deposited');

      expect(await timeLock.balanceOf(holder)).to.equal(amountToDeposit);
    });
  });

  describe('Withdraw', () => {
    it('should withdraw after lock duration passes', async () => {
      const { token, timeLock, depositor } = await loadFixture(
        deployTimelockAndDepositFixture,
      );

      const tokenBalanceBefore = await token.balanceOf(depositor);

      await timeLock.connect(depositor).requestWithdraw(amountToDeposit);

      await time.increase(timeLockDuration);

      await timeLock.connect(depositor).withdraw(0);

      const tokenBalanceAfter = await token.balanceOf(depositor);
      const tokensReceivedAfterWithdraw =
        tokenBalanceAfter - tokenBalanceBefore;

      // Check if next id is correctly incremented
      expect(await timeLock.userVsNextID(depositor)).to.equal(1);

      // Check if withdrawal status is RELEASED
      const withdrawalRequest = await timeLock.userVsWithdrawals(depositor, 0);

      // enum WithdrawStatus {
      //      UNUSED, 0
      //      UNLOCKING, 1
      //      RELEASED, 2
      //      CANCELLED 3
      // }

      expect(withdrawalRequest.status).to.equal(2);

      expect(tokensReceivedAfterWithdraw).to.equal(amountToDeposit);
    });

    it('should withdraw ignoring lock duration for `MIGRATOR` role', async () => {
      const {
        token,
        timeLock,
        depositor,
        deployer: admin,
      } = await loadFixture(deployTimelockAndDepositFixture);

      // Grant `MIGRATOR` role
      await timeLock
        .connect(admin)
        .grantRole(await timeLock.MIGRATOR_ROLE(), depositor);

      const tokenBalanceBefore = await token.balanceOf(depositor);

      await timeLock.connect(depositor).requestWithdraw(amountToDeposit);

      // Don't wait for lock duration

      await timeLock.connect(depositor).withdraw(0);

      const tokenBalanceAfter = await token.balanceOf(depositor);
      const tokensReceivedAfterWithdraw =
        tokenBalanceAfter - tokenBalanceBefore;

      expect(tokensReceivedAfterWithdraw).to.equal(amountToDeposit);
    });

    it('should withdraw multiple requests after lock duration passes', async () => {
      const { token, timeLock, depositor } = await loadFixture(
        deployTimelockAndDepositFixture,
      );

      const amountToWithdraw = amountToDeposit / 2n;

      const tokenBalanceBefore = await token.balanceOf(depositor);

      // First
      await timeLock.connect(depositor).requestWithdraw(amountToWithdraw);
      // Second
      await timeLock.connect(depositor).requestWithdraw(amountToWithdraw);

      await time.increase(timeLockDuration);

      await timeLock.connect(depositor).withdrawMultiple([0, 1]);

      const tokenBalanceAfter = await token.balanceOf(depositor);
      const tokensReceivedAfterWithdraw =
        tokenBalanceAfter - tokenBalanceBefore;

      expect(tokensReceivedAfterWithdraw).to.equal(amountToDeposit);
    });

    it('should revert if lock duration has not passed', async () => {
      const { timeLock, depositor } = await loadFixture(
        deployTimelockAndDepositFixture,
      );
      await timeLock.connect(depositor).requestWithdraw(amountToDeposit);

      await expect(
        timeLock.connect(depositor).withdraw(0),
      ).to.be.revertedWithCustomError(timeLock, 'CannotWithdrawYet');
    });

    it('should cancel withdraw request', async () => {
      const { timeLock, depositor } = await loadFixture(
        deployTimelockAndDepositFixture,
      );

      await timeLock.connect(depositor).requestWithdraw(amountToDeposit);

      await time.increase(timeLockDuration);

      await timeLock.connect(depositor).cancelWithdrawalRequest(0);

      await expect(
        timeLock.connect(depositor).withdraw(0),
      ).to.be.revertedWithCustomError(timeLock, 'CannotWithdraw');
    });

    it('should cancel multiple withdraw requests', async () => {
      const { timeLock, depositor } = await loadFixture(
        deployTimelockAndDepositFixture,
      );

      const amountToWithdraw = amountToDeposit / 2n;

      // First (0)
      await timeLock.connect(depositor).requestWithdraw(amountToWithdraw);
      // Second (1)
      await timeLock.connect(depositor).requestWithdraw(amountToWithdraw);

      await time.increase(timeLockDuration);

      await timeLock
        .connect(depositor)
        .cancelMultipleWithdrawalRequests([0, 1]);

      await expect(
        timeLock.connect(depositor).withdraw(0),
      ).to.be.revertedWithCustomError(timeLock, 'CannotWithdraw');

      await expect(
        timeLock.connect(depositor).withdraw(1),
      ).to.be.revertedWithCustomError(timeLock, 'CannotWithdraw');
    });

    it('should revert when canceling request which is no unlocking', async () => {
      const { timeLock, depositor } = await loadFixture(
        deployTimelockAndDepositFixture,
      );

      await expect(
        timeLock.connect(depositor).cancelWithdrawalRequest(0),
      ).to.be.revertedWithCustomError(
        timeLock,
        'CannotCancelWithdrawalRequest',
      );
    });
  });

  describe('Admin', () => {
    it('should be able to pause/unpause the contract', async () => {
      const { timeLock, holder, token } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      // Pause the contract
      await timeLock.pause();

      // Try to deposit
      await token.connect(holder).approve(timeLock, amountToDeposit);
      await expect(
        timeLock.connect(holder).deposit(amountToDeposit, holder),
      ).to.be.revertedWithCustomError(timeLock, 'EnforcedPause');

      // Unpause the contract
      await timeLock.unpause();
      // Try again
      await expect(timeLock.connect(holder).deposit(amountToDeposit, holder)).to
        .not.be.reverted;
    });

    it('should not be able to pause/unpause the contract if caller is not admin', async () => {
      const { timeLock, holder: nonAdmin } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      // Assert that the account is not an admin
      expect(
        await timeLock.hasRole(await timeLock.DEFAULT_ADMIN_ROLE(), nonAdmin),
      ).to.be.false;

      // Try pausing the contract
      await expect(
        timeLock.connect(nonAdmin).pause(),
      ).to.be.revertedWithCustomError(
        timeLock,
        'AccessControlUnauthorizedAccount',
      );

      // Try unpausing the contract
      await expect(
        timeLock.connect(nonAdmin).unpause(),
      ).to.be.revertedWithCustomError(
        timeLock,
        'AccessControlUnauthorizedAccount',
      );
    });

    it('should be able to change time lock duration', async () => {
      const { timeLock } = await loadFixture(deployTokenAndTimeLockFixture);

      // Make sure time lock limits apply
      await expect(
        timeLock.changeTimeLock(minTimeLockDuration - 1),
      ).to.be.revertedWithCustomError(timeLock, 'TimelockOutOfRange');
      await expect(
        timeLock.changeTimeLock(maxTimeLockDuration + 1),
      ).to.be.revertedWithCustomError(timeLock, 'TimelockOutOfRange');

      const durationBeforeChange = await timeLock.timeLockDuration();
      const newDuration = durationBeforeChange + BigInt(24 * 60 * 60); // add one day
      await timeLock.changeTimeLock(newDuration);

      expect(await timeLock.timeLockDuration()).to.equal(newDuration);
    });

    it('should not be able to change time lock duration if caller is not admin', async () => {
      const { timeLock, holder: nonAdmin } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      // Assert that the account is not an admin
      expect(
        await timeLock.hasRole(await timeLock.DEFAULT_ADMIN_ROLE(), nonAdmin),
      ).to.be.false;

      // Try changing time lock duration
      await expect(
        timeLock.connect(nonAdmin).changeTimeLock(0),
      ).to.be.revertedWithCustomError(
        timeLock,
        'AccessControlUnauthorizedAccount',
      );
    });
  });

  describe('View', () => {
    it('should find unlocking ids', async () => {
      const { depositor, timeLock } = await loadFixture(
        deployTimelockAndDepositFixture,
      );

      // Make a bunch of withdrawal requests
      const withdrawalCount = 5;
      const amountToWithdraw = amountToDeposit / BigInt(withdrawalCount);

      for (let i = 0; i < withdrawalCount; i++) {
        await timeLock.connect(depositor).requestWithdraw(amountToWithdraw);
      }

      // Withdraw one
      await time.increase(timeLockDuration);
      const idToWithdraw = Math.floor(withdrawalCount / 2);
      await timeLock.connect(depositor).withdraw(idToWithdraw);

      // Find ids
      const ids = await timeLock.findUnlockingIDs(
        depositor,
        0,
        withdrawalCount,
      );

      expect(ids).to.have.length(withdrawalCount - 1);

      // Out of bounds case
      const outOfBoundsIds = await timeLock.findUnlockingIDs(
        depositor,
        withdrawalCount + 1,
        withdrawalCount,
      );

      expect(outOfBoundsIds).to.have.length(0);

      // Reversed case
      const reversedSearchIds = await timeLock.findUnlockingIDs(
        depositor,
        withdrawalCount * -1 - 1,
        withdrawalCount * 2,
      );

      expect(reversedSearchIds).to.have.length(withdrawalCount - 1);

      // Out of bounds reversed case
      const outOfBoundsReversedSearchIds = await timeLock.findUnlockingIDs(
        depositor,
        withdrawalCount * -2,
        withdrawalCount,
      );

      expect(outOfBoundsReversedSearchIds).to.have.length(0);
    });
  });
});
