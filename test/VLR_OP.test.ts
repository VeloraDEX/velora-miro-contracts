import {
  loadFixture,
  impersonateAccount,
  setBalance,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { VLR_OP } from '../typechain-types';
import { ZeroAddress } from 'ethers';

describe('VLR_OP Token', function () {
  // Constants for testing
  const TEST_AMOUNT = 1000n * 10n ** 18n; // 1000 tokens for testing
  const SUPERCHAIN_TOKEN_BRIDGE = '0x4200000000000000000000000000000000000028';

  // Fixture to deploy VLR_OP token
  async function deployVLR_OPFixture() {
    const [deployer, otherAccount] = await ethers.getSigners();

    // Deploy a mock ERC20 token to serve as the remote token
    const MockERC20Factory = await ethers.getContractFactory('VLR');
    const remoteToken = await MockERC20Factory.deploy(deployer.address);

    // Use the deployer address as a mock bridge for testing
    const mockBridge = deployer.address;

    const VLR_OPFactory = await ethers.getContractFactory('VLR_OP');
    const vlr_op = await VLR_OPFactory.deploy(
      remoteToken.getAddress(),
      mockBridge,
    );

    return {
      vlr_op,
      remoteToken,
      mockBridge,
      deployer,
      otherAccount,
    };
  }

  describe('Deployment', function () {
    it('Should deploy with correct token details', async function () {
      const { vlr_op, remoteToken, mockBridge } =
        await loadFixture(deployVLR_OPFixture);

      // Verify token details
      expect(await vlr_op.name()).to.equal('Velora');
      expect(await vlr_op.symbol()).to.equal('VLR');
      expect(await vlr_op.decimals()).to.equal(18);

      // Verify remote token and bridge settings
      expect(await vlr_op.REMOTE_TOKEN()).to.equal(
        await remoteToken.getAddress(),
      );
      expect(await vlr_op.BRIDGE()).to.equal(mockBridge);
    });

    it('Should have the correct version', async function () {
      const { vlr_op } = await loadFixture(deployVLR_OPFixture);
      expect(await vlr_op.version()).to.equal('1.3.0');
    });
  });

  describe('Interface Support', function () {
    // Use hardcoded interface IDs that we've verified work
    const IERC20_ID = '0x36372b07';
    const IERC165_ID = '0x01ffc9a7';
    const IERC20Permit_ID = '0x9d8ff7da';
    const IOptimismMintableERC20_ID = '0xec4fc8e3';
    const ILegacyMintableERC20_ID = '0x1d1d8b63';

    it('Should support IERC165, IERC20, and ERC20Permit interfaces', async function () {
      const { vlr_op } = await loadFixture(deployVLR_OPFixture);

      expect(await vlr_op.supportsInterface(IERC20_ID)).to.be.true;
      expect(await vlr_op.supportsInterface(IERC165_ID)).to.be.true;
      expect(await vlr_op.supportsInterface(IERC20Permit_ID)).to.be.true;
      expect(await vlr_op.supportsInterface(ILegacyMintableERC20_ID)).to.be
        .true;
      expect(await vlr_op.supportsInterface(IOptimismMintableERC20_ID)).to.be
        .true;
    });

    it('Should support IOptimismMintableERC20 interface', async function () {
      const { vlr_op } = await loadFixture(deployVLR_OPFixture);

      expect(await vlr_op.supportsInterface(IOptimismMintableERC20_ID)).to.be
        .true;
    });
  });

  // New test suite for ERC20Permit functionality
  describe('ERC20Permit Functionality', function () {
    it('Should allow approvals via permit', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      const value = ethers.parseEther('10');
      const deadline = ethers.MaxUint256;

      // Get the current nonce for the owner
      const nonce = await vlr_op.nonces(deployer);

      // Get domain separator
      const domain = {
        name: await vlr_op.name(),
        version: '1',
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await vlr_op.getAddress(),
      };

      // Define the permit type
      const types = {
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      };

      // Create the permit values
      const values = {
        owner: deployer.address,
        spender: otherAccount.address,
        value: value,
        nonce: nonce,
        deadline: deadline,
      };

      // Sign the permit
      const signature = await deployer.signTypedData(domain, types, values);

      // Split the signature into its components
      const sig = ethers.Signature.from(signature);

      // Before permit, allowance should be 0
      expect(
        await vlr_op.allowance(deployer.address, otherAccount.address),
      ).to.equal(0);

      // Execute the permit function
      await vlr_op.permit(
        deployer.address,
        otherAccount.address,
        value,
        deadline,
        sig.v,
        sig.r,
        sig.s,
      );

      // After permit, allowance should be set to the value
      expect(
        await vlr_op.allowance(deployer.address, otherAccount.address),
      ).to.equal(value);

      // Nonce should be incremented
      expect(await vlr_op.nonces(deployer)).to.equal(nonce + 1n);
    });

    it('Should revert permit with invalid signature', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      const value = ethers.parseEther('10');
      const deadline = ethers.MaxUint256;
      const invalidSig = {
        v: 27,
        r: '0x0000000000000000000000000000000000000000000000000000000000000001',
        s: '0x0000000000000000000000000000000000000000000000000000000000000002',
      };

      // Try to execute permit with invalid signature
      await expect(
        vlr_op.permit(
          deployer.address,
          otherAccount.address,
          value,
          deadline,
          invalidSig.v,
          invalidSig.r,
          invalidSig.s,
        ),
      ).to.be.reverted;
    });

    it('Should revert permit after deadline', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      const value = ethers.parseEther('10');
      // Use a deadline in the past (block.timestamp - 1 day)
      const currentTimestamp = Math.floor(Date.now() / 1000);
      const pastDeadline = currentTimestamp - 86400; // 1 day in the past

      // Get the current nonce for the owner
      const nonce = await vlr_op.nonces(deployer);

      // Get domain separator
      const domain = {
        name: await vlr_op.name(),
        version: '1',
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await vlr_op.getAddress(),
      };

      // Define the permit type
      const types = {
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      };

      // Create the permit values with past deadline
      const values = {
        owner: deployer.address,
        spender: otherAccount.address,
        value: value,
        nonce: nonce,
        deadline: pastDeadline,
      };

      // Sign the permit
      const signature = await deployer.signTypedData(domain, types, values);

      // Split the signature into its components
      const sig = ethers.Signature.from(signature);

      // Execute the permit function - should fail due to expired deadline
      await expect(
        vlr_op.permit(
          deployer.address,
          otherAccount.address,
          value,
          pastDeadline,
          sig.v,
          sig.r,
          sig.s,
        ),
      ).to.be.revertedWithCustomError(vlr_op, 'ERC2612ExpiredSignature');
    });
  });

  describe('Minting and Burning (Bridge Functions)', function () {
    it('Should allow minting by the bridge', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      // Mint tokens to otherAccount
      await vlr_op.mint(otherAccount.address, TEST_AMOUNT);

      // Check balance
      expect(await vlr_op.balanceOf(otherAccount.address)).to.equal(
        TEST_AMOUNT,
      );
    });

    it('Should revert minting if not called by the bridge', async function () {
      const { vlr_op, otherAccount } = await loadFixture(deployVLR_OPFixture);

      // Try to mint tokens as non-bridge account
      await expect(
        vlr_op.connect(otherAccount).mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWith(
        'OptimismMintableERC20: only bridge can mint and burn',
      );
    });

    it('Should allow burning by the bridge', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      // First mint tokens to otherAccount
      await vlr_op.mint(otherAccount.address, TEST_AMOUNT);

      // Approve the bridge (deployer) to burn tokens
      await vlr_op.connect(otherAccount).approve(deployer.address, TEST_AMOUNT);

      // Burn tokens
      await vlr_op.burn(otherAccount.address, TEST_AMOUNT);

      // Check balance
      expect(await vlr_op.balanceOf(otherAccount.address)).to.equal(0);
    });

    it('Should revert burning if not called by the bridge', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      // First mint tokens to otherAccount
      await vlr_op.mint(otherAccount.address, TEST_AMOUNT);

      // Try to burn tokens as non-bridge account
      await expect(
        vlr_op.connect(otherAccount).burn(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWith(
        'OptimismMintableERC20: only bridge can mint and burn',
      );
    });
  });

  describe('Function Override Resolution', function () {
    it('Should properly resolve the allowance function override', async function () {
      const { vlr_op, deployer, otherAccount } =
        await loadFixture(deployVLR_OPFixture);

      // Set an allowance
      const allowanceAmount = 500n * 10n ** 18n;
      await vlr_op.approve(otherAccount.address, allowanceAmount);

      // Check the allowance is correctly set
      expect(
        await vlr_op.allowance(deployer.address, otherAccount.address),
      ).to.equal(allowanceAmount);

      // Update the allowance
      const newAllowance = 300n * 10n ** 18n;
      await vlr_op.approve(otherAccount.address, newAllowance);

      // Check the allowance is correctly updated
      expect(
        await vlr_op.allowance(deployer.address, otherAccount.address),
      ).to.equal(newAllowance);
    });

    it('Should properly resolve the decimals function override', async function () {
      const { vlr_op } = await loadFixture(deployVLR_OPFixture);

      // Check decimals matches the constructor parameter (18)
      expect(await vlr_op.decimals()).to.equal(18);

      // Check balances are scaled correctly with decimals
      const mintAmount = 1n * 10n ** 18n; // 1 token with 18 decimals
      await vlr_op.mint(vlr_op.BRIDGE(), mintAmount);

      // Verify the balance is stored with correct decimal scaling
      expect(await vlr_op.balanceOf(vlr_op.BRIDGE())).to.equal(mintAmount);
    });

    it('Should properly resolve the version function override', async function () {
      const { vlr_op } = await loadFixture(deployVLR_OPFixture);

      expect(await vlr_op.version()).to.equal('1.3.0');
    });
  });
});
