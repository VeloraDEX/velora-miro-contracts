import {
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { XYZ, IERC20 } from '../typechain-types';
import { ZeroAddress } from 'ethers';

describe('XYZ Token', function () {
  // Constants for testing
  const INITIAL_SUPPLY = 2_000_000_000n * 10n ** 18n; // 2 billion tokens
  const MINT_CAP = 2n; // 2% per year
  const MINT_COOLDOWN = 365n * 24n * 60n * 60n; // 1 year in seconds
  const TEST_AMOUNT = 1000n * 10n ** 18n; // 1000 tokens for testing

  // Fixture to deploy XYZ token with the deployer as owner
  async function deployXYZFixture() {
    const [deployer, otherAccount] = await ethers.getSigners();

    const XYZFactory = await ethers.getContractFactory('XYZ');
    const xyz = await XYZFactory.deploy(deployer.address);

    return {
      xyz,
      deployer,
      otherAccount,
    };
  }

  // Fixture to deploy XYZ token with a non-deployer account as owner
  async function deployWithCustomOwnerFixture() {
    const [deployer, owner, otherAccount] = await ethers.getSigners();

    const XYZFactory = await ethers.getContractFactory('XYZ');
    const xyz = await XYZFactory.deploy(owner.address);

    return {
      xyz,
      deployer,
      owner,
      otherAccount,
    };
  }

  // Fixture to deploy XYZ and test ERC20 token for recovery testing
  async function deployWithTestTokenFixture() {
    const { xyz, deployer, otherAccount } = await loadFixture(deployXYZFixture);

    // Deploy a custom ERC20 token for testing that includes the XYZ token
    const XYZFactory = await ethers.getContractFactory('XYZ');
    const testToken = await XYZFactory.deploy(deployer.address);

    // Get the initial supply as mint amount
    const mintAmount = await testToken.balanceOf(deployer.address);

    return {
      xyz,
      testToken,
      deployer,
      otherAccount,
      mintAmount,
    };
  }

  // Fixture to deploy XYZ and advance time past the unlock timestamp
  async function deployXYZAndAdvanceTimeFixture() {
    const { xyz, deployer, otherAccount } = await loadFixture(deployXYZFixture);

    // Get the mint unlock timestamp from the contract
    const mintUnlockTimestamp = await xyz.MINT_UNLOCK_TIMESTAMP();

    // Advance time past the unlock timestamp
    await time.setNextBlockTimestamp(Number(mintUnlockTimestamp) + 1);

    return {
      xyz,
      deployer,
      otherAccount,
    };
  }

  describe('Timestamp Constants', function () {
    it('Should verify contract MINT_UNLOCK_TIMESTAMP represents November 15, 2025 at 12:00:00 UTC', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      // 1. Get the timestamp constant from the contract
      const contractTimestamp = await xyz.MINT_UNLOCK_TIMESTAMP();

      // 2. Convert the contract timestamp to a date and verify components
      const resultDate = new Date(Number(contractTimestamp) * 1000);

      // 3. Check if the date components match November 15, 2025, 12:00:00 UTC
      expect(resultDate.getUTCFullYear()).to.equal(2025);
      expect(resultDate.getUTCMonth() + 1).to.equal(11); // Month is 0-indexed in JS Date
      expect(resultDate.getUTCDate()).to.equal(15);
      expect(resultDate.getUTCHours()).to.equal(12);
      expect(resultDate.getUTCMinutes()).to.equal(0);
      expect(resultDate.getUTCSeconds()).to.equal(0);

      // 4. Log the actual timestamp value from the contract for clarity
      console.log(`Contract MINT_UNLOCK_TIMESTAMP: ${contractTimestamp}`);
      console.log(`Which corresponds to: ${resultDate.toUTCString()}`);
    });
  });

  describe('Deployment', function () {
    it('Should set the correct name and symbol', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      expect(await xyz.name()).to.equal('XYZToken');
      expect(await xyz.symbol()).to.equal('XYZ');
    });

    it('Should set the right owner', async function () {
      const { xyz, deployer } = await loadFixture(deployXYZFixture);

      expect(await xyz.owner()).to.equal(deployer.address);
    });

    it('Should set a custom owner if specified', async function () {
      const { xyz, owner } = await loadFixture(deployWithCustomOwnerFixture);

      expect(await xyz.owner()).to.equal(owner.address);
    });

    it('Should mint the initial supply to the owner', async function () {
      const { xyz, deployer } = await loadFixture(deployXYZFixture);

      expect(await xyz.balanceOf(deployer.address)).to.equal(INITIAL_SUPPLY);
      expect(await xyz.totalSupply()).to.equal(INITIAL_SUPPLY);
    });

    it('Should mint the initial supply to a custom owner', async function () {
      const { xyz, owner } = await loadFixture(deployWithCustomOwnerFixture);

      expect(await xyz.balanceOf(owner.address)).to.equal(INITIAL_SUPPLY);
    });

    it('Should revert if owner is zero address', async function () {
      const XYZFactory = await ethers.getContractFactory('XYZ');

      await expect(
        XYZFactory.deploy(ZeroAddress),
      ).to.be.revertedWithCustomError(XYZFactory, 'OwnableInvalidOwner');
    });
  });

  describe('Minting', function () {
    it('Should allow owner to mint after unlock time', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      await expect(xyz.mint(otherAccount.address, TEST_AMOUNT))
        .to.emit(xyz, 'TokensMinted')
        .withArgs(otherAccount.address, TEST_AMOUNT);

      expect(await xyz.balanceOf(otherAccount.address)).to.equal(TEST_AMOUNT);
    });

    it('Should update mintingAllowedAfter after minting', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      // Get the state before minting
      const beforeAllowed = await xyz.mintingAllowedAfter();

      // Perform the mint
      await xyz.mint(otherAccount.address, TEST_AMOUNT);

      // Verify the updated mintingAllowedAfter
      const afterAllowed = await xyz.mintingAllowedAfter();
      expect(afterAllowed).to.not.equal(beforeAllowed);

      const latestBlock = await ethers.provider.getBlock('latest');
      expect(afterAllowed).to.equal(
        BigInt(latestBlock?.timestamp || 0) + MINT_COOLDOWN,
      );
    });

    it('Should revert if minting before unlock time', async function () {
      const { xyz, otherAccount } = await loadFixture(deployXYZFixture);

      await expect(
        xyz.mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz, 'MintingTimelockActive');
    });

    it('Should revert if amount exceeds annual mint cap', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      // Calculate max mint amount (2% of total supply)
      const maxMintAmount = (INITIAL_SUPPLY * MINT_CAP) / 100n;
      const excessAmount = maxMintAmount + 1n;

      await expect(
        xyz.mint(otherAccount.address, excessAmount),
      ).to.be.revertedWithCustomError(xyz, 'AnnualMintLimitExceeded');
    });

    it('Should mint exactly the max cap amount without reverting', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      // Calculate max mint amount (2% of total supply)
      const maxMintAmount = await xyz.getMaxMintAmount();

      await expect(xyz.mint(otherAccount.address, maxMintAmount))
        .to.emit(xyz, 'TokensMinted')
        .withArgs(otherAccount.address, maxMintAmount);

      expect(await xyz.balanceOf(otherAccount.address)).to.equal(maxMintAmount);
    });

    it('Should revert if destination is zero address', async function () {
      const { xyz, testToken, deployer, mintAmount } = await loadFixture(
        deployWithTestTokenFixture,
      );

      await testToken.transfer(xyz.target, mintAmount);

      // Now the contract checks for zero address in the destination parameter
      await expect(
        xyz.recoverERC20(testToken.target, ZeroAddress, mintAmount),
      ).to.be.revertedWithCustomError(xyz, 'ZeroAddressNotAllowed');
    });

    it('Should revert if non-owner tries to mint', async function () {
      const { xyz, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      await expect(
        xyz.connect(otherAccount).mint(otherAccount.address, TEST_AMOUNT),
      )
        .to.be.revertedWithCustomError(xyz, 'OwnableUnauthorizedAccount')
        .withArgs(otherAccount.address);
    });
  });

  describe('getMaxMintAmount', function () {
    it('Should return the correct max mint amount', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      const expectedMaxMint = (INITIAL_SUPPLY * MINT_CAP) / 100n;
      expect(await xyz.getMaxMintAmount()).to.equal(expectedMaxMint);
    });

    it('Should update max mint amount when total supply changes', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      // Get initial max mint
      const initialMaxMint = await xyz.getMaxMintAmount();

      // Mint some tokens
      await xyz.mint(otherAccount.address, TEST_AMOUNT);

      // Calculate new expected max mint
      const newTotalSupply = INITIAL_SUPPLY + TEST_AMOUNT;
      const expectedNewMaxMint = (newTotalSupply * MINT_CAP) / 100n;

      expect(await xyz.getMaxMintAmount()).to.equal(expectedNewMaxMint);
      expect(await xyz.getMaxMintAmount()).to.be.gt(initialMaxMint);
    });
  });

  describe('Token Recovery', function () {
    it('Should allow owner to recover ERC20 tokens', async function () {
      const { xyz, testToken, deployer, otherAccount, mintAmount } =
        await loadFixture(deployWithTestTokenFixture);

      // Send some test tokens to the XYZ contract
      await testToken.transfer(xyz.target, mintAmount);
      expect(await testToken.balanceOf(xyz.target)).to.equal(mintAmount);

      // Recover the tokens
      await expect(
        xyz.recoverERC20(testToken.target, otherAccount.address, mintAmount),
      )
        .to.emit(xyz, 'TokenRecovered')
        .withArgs(testToken.target, mintAmount, otherAccount.address);

      // Check balances
      expect(await testToken.balanceOf(xyz.target)).to.equal(0);
      expect(await testToken.balanceOf(otherAccount.address)).to.equal(
        mintAmount,
      );
    });

    it('Should revert when trying to recover the base token', async function () {
      const { xyz, deployer, otherAccount } =
        await loadFixture(deployXYZFixture);

      await expect(
        xyz.recoverERC20(xyz.target, otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz, 'CannotRecoverBaseToken');
    });

    it('Should revert if recovery destination is zero address', async function () {
      const { xyz, testToken, deployer, mintAmount } = await loadFixture(
        deployWithTestTokenFixture,
      );

      await testToken.transfer(xyz.target, mintAmount);

      // The contract checks for zero address in the destination parameter
      await expect(
        xyz.recoverERC20(testToken.target, ZeroAddress, mintAmount),
      ).to.be.revertedWithCustomError(xyz, 'ZeroAddressNotAllowed');
    });

    it('Should revert if token address is zero', async function () {
      const { xyz, otherAccount } = await loadFixture(deployXYZFixture);

      await expect(
        xyz.recoverERC20(ZeroAddress, otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz, 'ZeroAddressNotAllowed');
    });

    it('Should revert if non-owner tries to recover tokens', async function () {
      const { xyz, testToken, otherAccount, mintAmount } = await loadFixture(
        deployWithTestTokenFixture,
      );

      await testToken.transfer(xyz.target, mintAmount);

      await expect(
        xyz
          .connect(otherAccount)
          .recoverERC20(testToken.target, otherAccount.address, mintAmount),
      )
        .to.be.revertedWithCustomError(xyz, 'OwnableUnauthorizedAccount')
        .withArgs(otherAccount.address);
    });

    it('Should revert if amount is zero', async function () {
      const { xyz, testToken, deployer, otherAccount, mintAmount } =
        await loadFixture(deployWithTestTokenFixture);

      await testToken.transfer(xyz.target, mintAmount);

      // The contract now checks for zero amounts
      await expect(
        xyz.recoverERC20(testToken.target, otherAccount.address, 0),
      ).to.be.revertedWithCustomError(xyz, 'ZeroAmountNotAllowed');
    });
  });

  describe('Interface Support', function () {
    it('Should support IERC165 interface', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      const IERC165_ID = '0x01ffc9a7';
      expect(await xyz.supportsInterface(IERC165_ID)).to.be.true;
    });

    it('Should support IERC20 interface', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      const IERC20_ID = '0x36372b07';
      expect(await xyz.supportsInterface(IERC20_ID)).to.be.true;
    });

    it('Should support ERC20Permit interface', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      const ERC20PERMIT_ID = '0x9d8ff7da';
      expect(await xyz.supportsInterface(ERC20PERMIT_ID)).to.be.true;
    });

    it('Should not support random interface ID', async function () {
      const { xyz } = await loadFixture(deployXYZFixture);

      const RANDOM_ID = '0x12345678';
      expect(await xyz.supportsInterface(RANDOM_ID)).to.be.false;
    });
  });

  // New test suite for ERC20Permit functionality
  describe('ERC20Permit Functionality', function () {
    it('Should allow approvals via permit', async function () {
      const { xyz, deployer, otherAccount } =
        await loadFixture(deployXYZFixture);

      const value = ethers.parseEther('10');
      const deadline = ethers.MaxUint256;

      // Get the current nonce for the owner
      const nonce = await xyz.nonces(deployer);

      // Get domain separator
      const domain = {
        name: await xyz.name(),
        version: '1',
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await xyz.getAddress(),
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
        await xyz.allowance(deployer.address, otherAccount.address),
      ).to.equal(0);

      // Execute the permit function
      await xyz.permit(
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
        await xyz.allowance(deployer.address, otherAccount.address),
      ).to.equal(value);

      // Nonce should be incremented
      expect(await xyz.nonces(deployer)).to.equal(nonce + 1n);
    });

    it('Should revert permit with invalid signature', async function () {
      const { xyz, deployer, otherAccount } =
        await loadFixture(deployXYZFixture);

      const value = ethers.parseEther('10');
      const deadline = ethers.MaxUint256;
      const invalidSig = {
        v: 27,
        r: '0x0000000000000000000000000000000000000000000000000000000000000001',
        s: '0x0000000000000000000000000000000000000000000000000000000000000002',
      };

      // Try to execute permit with invalid signature
      await expect(
        xyz.permit(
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
      const { xyz, deployer, otherAccount } =
        await loadFixture(deployXYZFixture);

      const value = ethers.parseEther('10');
      // Use a deadline in the past (block.timestamp - 1 day)
      const currentTimestamp = Math.floor(Date.now() / 1000);
      const pastDeadline = currentTimestamp - 86400; // 1 day in the past

      // Get the current nonce for the owner
      const nonce = await xyz.nonces(deployer);

      // Get domain separator
      const domain = {
        name: await xyz.name(),
        version: '1',
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await xyz.getAddress(),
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
        xyz.permit(
          deployer.address,
          otherAccount.address,
          value,
          pastDeadline,
          sig.v,
          sig.r,
          sig.s,
        ),
      ).to.be.revertedWithCustomError(xyz, 'ERC2612ExpiredSignature');
    });
  });

  describe('ERC20 Standard Functionality', function () {
    it('Should allow burning of tokens', async function () {
      const { xyz, deployer } = await loadFixture(deployXYZFixture);

      await expect(xyz.burn(TEST_AMOUNT))
        .to.emit(xyz, 'Transfer')
        .withArgs(deployer.address, ZeroAddress, TEST_AMOUNT);

      expect(await xyz.balanceOf(deployer.address)).to.equal(
        INITIAL_SUPPLY - TEST_AMOUNT,
      );
      expect(await xyz.totalSupply()).to.equal(INITIAL_SUPPLY - TEST_AMOUNT);
    });
  });

  describe('Time and Mint Restriction Interactions', function () {
    it('Should allow minting again after cooldown period', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      // First mint
      await xyz.mint(otherAccount.address, TEST_AMOUNT);

      // Try minting again immediately (should fail)
      await expect(
        xyz.mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz, 'MintingTimelockActive');

      // Advance time by cooldown period
      const nextMintTime = await xyz.mintingAllowedAfter();
      await time.setNextBlockTimestamp(Number(nextMintTime) + 1);

      // Should be able to mint again
      await expect(xyz.mint(otherAccount.address, TEST_AMOUNT))
        .to.emit(xyz, 'TokensMinted')
        .withArgs(otherAccount.address, TEST_AMOUNT);
    });

    it('Should allow minting exactly at the unlock timestamp', async function () {
      const { xyz, deployer, otherAccount } =
        await loadFixture(deployXYZFixture);

      // Get the unlock timestamp
      const unlockTimestamp = await xyz.MINT_UNLOCK_TIMESTAMP();

      // Try to mint 1 second before unlock (should fail)
      await time.setNextBlockTimestamp(Number(unlockTimestamp) - 1);
      await expect(
        xyz.mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(xyz, 'MintingTimelockActive');

      // Set time to exactly the unlock timestamp
      await time.setNextBlockTimestamp(Number(unlockTimestamp));

      // Minting should now succeed exactly at the unlock timestamp
      await expect(xyz.mint(otherAccount.address, TEST_AMOUNT))
        .to.emit(xyz, 'TokensMinted')
        .withArgs(otherAccount.address, TEST_AMOUNT);

      expect(await xyz.balanceOf(otherAccount.address)).to.equal(TEST_AMOUNT);
    });

    it('Should compound the mint cap over multiple years', async function () {
      const { xyz, deployer, otherAccount } = await loadFixture(
        deployXYZAndAdvanceTimeFixture,
      );

      // First year
      const maxMintYear1 = await xyz.getMaxMintAmount();
      await xyz.mint(otherAccount.address, maxMintYear1);

      // Advance time by cooldown period
      let nextMintTime = await xyz.mintingAllowedAfter();
      await time.setNextBlockTimestamp(Number(nextMintTime) + 1);

      // Second year - max mint should be higher due to increased total supply
      const maxMintYear2 = await xyz.getMaxMintAmount();
      expect(maxMintYear2).to.be.gt(maxMintYear1);

      await xyz.mint(otherAccount.address, maxMintYear2);

      // Total minted over two years
      const totalMinted = maxMintYear1 + maxMintYear2;
      expect(await xyz.balanceOf(otherAccount.address)).to.equal(totalMinted);
    });
  });
});
