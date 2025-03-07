import {
  loadFixture,
  impersonateAccount,
  setBalance,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { XYZ_OP } from '../typechain-types';
import { ZeroAddress } from 'ethers';

describe('XYZ_OP Token', function () {
  // Constants for testing
  const TEST_AMOUNT = 1000n * 10n ** 18n; // 1000 tokens for testing
  const SUPERCHAIN_TOKEN_BRIDGE = '0x4200000000000000000000000000000000000028';

  // Fixture to deploy XYZ_OP token
  async function deployXYZ_OPFixture() {
    const [deployer, otherAccount] = await ethers.getSigners();

    // Deploy a mock ERC20 token to serve as the remote token
    const MockERC20Factory = await ethers.getContractFactory('XYZ');
    const remoteToken = await MockERC20Factory.deploy(deployer.address);

    // Use the deployer address as a mock bridge for testing
    const mockBridge = deployer.address;

    const XYZ_OPFactory = await ethers.getContractFactory('XYZ_OP');
    const xyz_op = await XYZ_OPFactory.deploy(
      remoteToken.getAddress(),
      mockBridge,
    );

    return {
      xyz_op,
      remoteToken,
      mockBridge,
      deployer,
      otherAccount,
    };
  }

  describe('Deployment', function () {
    it('Should deploy with correct token details', async function () {
      const { xyz_op, remoteToken, mockBridge } =
        await loadFixture(deployXYZ_OPFixture);

      // Verify token details
      expect(await xyz_op.name()).to.equal('XYZToken');
      expect(await xyz_op.symbol()).to.equal('XYZ');
      expect(await xyz_op.decimals()).to.equal(18);

      // Verify remote token and bridge settings
      expect(await xyz_op.REMOTE_TOKEN()).to.equal(
        await remoteToken.getAddress(),
      );
      expect(await xyz_op.BRIDGE()).to.equal(mockBridge);
    });

    it('Should have the correct version', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);
      expect(await xyz_op.version()).to.equal('1.0.0');
    });
  });

  describe('Interface Support', function () {
    // Use hardcoded interface IDs that we've verified work
    const IERC20_ID = '0x36372b07';
    const IERC165_ID = '0x01ffc9a7';
    const IERC20Permit_ID = '0x9d8ff7da';
    const IERC7802_ID = '0x33331994';
    const IOptimismMintableERC20_ID = '0xec4fc8e3';

    it('Should support IERC20 and IERC165 interfaces', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);

      expect(await xyz_op.supportsInterface(IERC20_ID)).to.be.true;
      expect(await xyz_op.supportsInterface(IERC165_ID)).to.be.true;
    });

    it('Should support ERC20Permit interface', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);

      expect(await xyz_op.supportsInterface(IERC20Permit_ID)).to.be.true;
    });

    it('Should support IERC7802 interface', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);

      expect(await xyz_op.supportsInterface(IERC7802_ID)).to.be.true;
    });

    it('Should support IOptimismMintableERC20 interface', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);

      expect(await xyz_op.supportsInterface(IOptimismMintableERC20_ID)).to.be
        .true;
    });
  });

  describe('Minting and Burning (Bridge Functions)', function () {
    it('Should allow minting by the bridge', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // Mint tokens to otherAccount
      await xyz_op.mint(otherAccount.address, TEST_AMOUNT);

      // Check balance
      expect(await xyz_op.balanceOf(otherAccount.address)).to.equal(
        TEST_AMOUNT,
      );
    });

    it('Should revert minting if not called by the bridge', async function () {
      const { xyz_op, otherAccount } = await loadFixture(deployXYZ_OPFixture);

      // Try to mint tokens as non-bridge account
      await expect(
        xyz_op.connect(otherAccount).mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWith(
        'OptimismMintableERC20: only bridge can mint and burn',
      );
    });

    it('Should allow burning by the bridge', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // First mint tokens to otherAccount
      await xyz_op.mint(otherAccount.address, TEST_AMOUNT);

      // Approve the bridge (deployer) to burn tokens
      await xyz_op.connect(otherAccount).approve(deployer.address, TEST_AMOUNT);

      // Burn tokens
      await xyz_op.burn(otherAccount.address, TEST_AMOUNT);

      // Check balance
      expect(await xyz_op.balanceOf(otherAccount.address)).to.equal(0);
    });

    it('Should revert burning if not called by the bridge', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // First mint tokens to otherAccount
      await xyz_op.mint(otherAccount.address, TEST_AMOUNT);

      // Try to burn tokens as non-bridge account
      await expect(
        xyz_op.connect(otherAccount).burn(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWith(
        'OptimismMintableERC20: only bridge can mint and burn',
      );
    });
  });

  describe('Crosschain Functions (IERC7802)', function () {
    it('Should allow crosschainMint from SuperchainTokenBridge', async function () {
      const { xyz_op, otherAccount } = await loadFixture(deployXYZ_OPFixture);

      // Set up the SUPERCHAIN_TOKEN_BRIDGE impersonation
      await impersonateAccount(SUPERCHAIN_TOKEN_BRIDGE);
      await setBalance(SUPERCHAIN_TOKEN_BRIDGE, ethers.parseEther('1'));

      // Get a signer for the SuperchainTokenBridge
      const superchainBridgeSigner = await ethers.getSigner(
        SUPERCHAIN_TOKEN_BRIDGE,
      );

      // Now call crosschainMint from the impersonated address
      await xyz_op
        .connect(superchainBridgeSigner)
        .crosschainMint(otherAccount.address, TEST_AMOUNT);

      // Verify the tokens were minted
      expect(await xyz_op.balanceOf(otherAccount.address)).to.equal(
        TEST_AMOUNT,
      );
    });

    it('Should revert crosschainMint if not called by SuperchainTokenBridge', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // Try to call crosschainMint from a non-bridge account
      await expect(
        xyz_op
          .connect(deployer)
          .crosschainMint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz_op, 'Unauthorized');
    });

    it('Should allow crosschainBurn from SuperchainTokenBridge', async function () {
      const { xyz_op, otherAccount } = await loadFixture(deployXYZ_OPFixture);

      // First mint some tokens using the regular mint function (as bridge)
      await xyz_op.mint(otherAccount.address, TEST_AMOUNT);

      // Set up the SUPERCHAIN_TOKEN_BRIDGE impersonation
      await impersonateAccount(SUPERCHAIN_TOKEN_BRIDGE);
      await setBalance(SUPERCHAIN_TOKEN_BRIDGE, ethers.parseEther('1'));

      // Get a signer for the SuperchainTokenBridge
      const superchainBridgeSigner = await ethers.getSigner(
        SUPERCHAIN_TOKEN_BRIDGE,
      );

      // Now call crosschainBurn from the impersonated address
      await xyz_op
        .connect(superchainBridgeSigner)
        .crosschainBurn(otherAccount.address, TEST_AMOUNT);

      // Verify the tokens were burned
      expect(await xyz_op.balanceOf(otherAccount.address)).to.equal(0);
    });

    it('Should revert crosschainBurn if not called by SuperchainTokenBridge', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // First mint some tokens
      await xyz_op.mint(otherAccount.address, TEST_AMOUNT);

      // Try to call crosschainBurn from a non-bridge account
      await expect(
        xyz_op
          .connect(deployer)
          .crosschainBurn(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz_op, 'Unauthorized');
    });
  });

  // Add this new test suite after the existing ERC20 Standard Functions tests
  describe('Function Override Resolution', function () {
    it('Should properly resolve the allowance function override', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // Set an allowance
      const allowanceAmount = 500n * 10n ** 18n;
      await xyz_op.approve(otherAccount.address, allowanceAmount);

      // Check the allowance is correctly set
      expect(
        await xyz_op.allowance(deployer.address, otherAccount.address),
      ).to.equal(allowanceAmount);

      // Update the allowance
      const newAllowance = 300n * 10n ** 18n;
      await xyz_op.approve(otherAccount.address, newAllowance);

      // Check the allowance is correctly updated
      expect(
        await xyz_op.allowance(deployer.address, otherAccount.address),
      ).to.equal(newAllowance);
    });

    it('Should properly resolve the decimals function override', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);

      // Check decimals matches the constructor parameter (18)
      expect(await xyz_op.decimals()).to.equal(18);

      // Check balances are scaled correctly with decimals
      const mintAmount = 1n * 10n ** 18n; // 1 token with 18 decimals
      await xyz_op.mint(xyz_op.BRIDGE(), mintAmount);

      // Verify the balance is stored with correct decimal scaling
      expect(await xyz_op.balanceOf(xyz_op.BRIDGE())).to.equal(mintAmount);
    });

    it('Should properly resolve the version function override', async function () {
      const { xyz_op } = await loadFixture(deployXYZ_OPFixture);

      // Check version returns the overridden value specified in XYZ_OP
      expect(await xyz_op.version()).to.equal('1.0.0');

      // This is different from the version() in SuperchainERC20 which returns "1.0.0-beta.8"
      // and different from OptimismMintableERC20 which has its own version
    });

    it('Should correctly handle inheritance from both parent contracts', async function () {
      const { xyz_op, deployer, otherAccount } =
        await loadFixture(deployXYZ_OPFixture);

      // Test SuperchainERC20 functionality (crosschainMint/crosschainBurn)
      // Set up the SUPERCHAIN_TOKEN_BRIDGE impersonation
      await impersonateAccount(SUPERCHAIN_TOKEN_BRIDGE);
      await setBalance(SUPERCHAIN_TOKEN_BRIDGE, ethers.parseEther('1'));
      const superchainBridgeSigner = await ethers.getSigner(
        SUPERCHAIN_TOKEN_BRIDGE,
      );

      // Test crosschainMint (from SuperchainERC20)
      await xyz_op
        .connect(superchainBridgeSigner)
        .crosschainMint(otherAccount.address, TEST_AMOUNT);
      expect(await xyz_op.balanceOf(otherAccount.address)).to.equal(
        TEST_AMOUNT,
      );

      // Test OptimismMintableERC20 functionality (mint/burn)
      // First mint some tokens to the deployer (who is acting as the bridge)
      await xyz_op.mint(deployer.address, TEST_AMOUNT);
      expect(await xyz_op.balanceOf(deployer.address)).to.equal(TEST_AMOUNT);

      // Test the harmony of the two parent contracts working together
      // Use the bridge to burn tokens from otherAccount (OptimismMintableERC20 functionality)
      await xyz_op.connect(otherAccount).approve(deployer.address, TEST_AMOUNT);
      await xyz_op.burn(otherAccount.address, TEST_AMOUNT);
      expect(await xyz_op.balanceOf(otherAccount.address)).to.equal(0);

      // Now use SuperchainTokenBridge to burn tokens from deployer (SuperchainERC20 functionality)
      await xyz_op
        .connect(superchainBridgeSigner)
        .crosschainBurn(deployer.address, TEST_AMOUNT);
      expect(await xyz_op.balanceOf(deployer.address)).to.equal(0);
    });
  });
});
