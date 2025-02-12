import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { TimeLockedERC20__factory } from '../typechain-types';

describe.only('TimeLockedERC20', function () {
  const testTokenName = 'Test Token';
  const testTokenSymbol = 'TEST';
  const timeLockedTokenName = 'TimeLocked Token';
  const timeLockedTokenSymbol = 'TL';
  const testTokenAmountToMint = 1_000_000n * 10n ** 18n;

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 0;
  const maxTimeLockDuration = timeLockDuration * 2;

  async function deployAndMintTestTokenFixture() {
    const [, holder] = await ethers.getSigners();

    const token = await ethers.deployContract('MintableERC20', [
      testTokenName,
      testTokenSymbol,
    ]);

    await token.mint(holder.address, testTokenAmountToMint);

    expect(await token.balanceOf(holder.address)).to.equal(
      testTokenAmountToMint,
    );

    return { token, holder };
  }

  async function deployTokenAndTimeLockFixture() {
    const { token, holder } = await loadFixture(deployAndMintTestTokenFixture);

    const timeLock = await ethers.deployContract('TimeLockedERC20', [
      timeLockedTokenName,
      timeLockedTokenSymbol,
      token,
      timeLockDuration,
      minTimeLockDuration,
      maxTimeLockDuration,
    ]);

    return { token, timeLock, holder };
  }

  describe('Deployment', () => {
    describe('Valid deployment params', () => {
      it('should deploy with correct params', async () => {
        const { token, timeLock } = await loadFixture(
          deployTokenAndTimeLockFixture,
        );

        expect(await timeLock.asset()).to.equal(await token.getAddress());
        expect(await timeLock.timeLockDuration()).to.equal(timeLockDuration);
        expect(await timeLock.minTimeLockDuration()).to.equal(
          minTimeLockDuration,
        );
        expect(await timeLock.maxTimeLockDuration()).to.equal(
          maxTimeLockDuration,
        );
      });
    });

    describe('Invalid deployment params', () => {
      it('should revert if `timeLockDuration` > `maxTimeLockDuration`', async () => {
        const { token } = await loadFixture(deployTokenAndTimeLockFixture);

        await expect(
          ethers.deployContract('TimeLockedERC20', [
            timeLockedTokenName,
            timeLockedTokenSymbol,
            token,
            maxTimeLockDuration * 2, // duration > than maxTimeLockDuration
            minTimeLockDuration,
            maxTimeLockDuration,
          ]),
        ).to.revertedWithCustomError(
          { interface: TimeLockedERC20__factory.createInterface() },
          'TimelockOutOfRange',
        );
      });

      it('should revert if `timeLockDuration` < `minTimeLockDuration`', async () => {
        const { token } = await loadFixture(deployTokenAndTimeLockFixture);

        await expect(
          ethers.deployContract('TimeLockedERC20', [
            timeLockedTokenName,
            timeLockedTokenSymbol,
            token,
            timeLockDuration, // duration < than minTimeLockDuration
            timeLockDuration + 1,
            maxTimeLockDuration,
          ]),
        ).to.revertedWithCustomError(
          { interface: TimeLockedERC20__factory.createInterface() },
          'TimelockOutOfRange',
        );
      });
    });
  });

  describe('Deposit', () => {
    const amountToDeposit = 100n * 10n ** 18n;

    it('should deposit with `deposit`', async () => {
      const { token, timeLock, holder } = await loadFixture(
        deployTokenAndTimeLockFixture,
      );

      await token.connect(holder).approve(timeLock, amountToDeposit);

      await expect(timeLock.connect(holder).deposit(amountToDeposit)).to.emit(
        timeLock,
        'Deposited',
      );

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
          .depositWithPermit(amountToDeposit, permitData, {
            gasLimit: 8000000,
          }),
      ).to.emit(timeLock, 'Deposited');

      expect(await timeLock.balanceOf(holder)).to.equal(amountToDeposit);
    });
  });
});
