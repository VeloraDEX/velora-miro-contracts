import {
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { VLR, IERC20 } from '../typechain-types';
import { ZeroAddress } from 'ethers';

describe('VLR Token', function () {
  // Constants for testing
  const INITIAL_SUPPLY = 2_000_000_000n * 10n ** 18n; // 2 billion tokens
  const MINT_CAP = 2n; // 2% per year
  const MINT_COOLDOWN = 365n * 24n * 60n * 60n; // 1 year in seconds
  const TEST_AMOUNT = 1000n * 10n ** 18n; // 1000 tokens for testing

  // Fixture to deploy VLR token with the deployer as owner
  async function deployVLRFixture() {
    const [deployer, otherAccount] = await ethers.getSigners();

    const VLRFactory = await ethers.getContractFactory('VLR');
    const vlr = await VLRFactory.deploy(deployer.address);

    return {
      vlr,
      deployer,
      otherAccount,
    };
  }

  // Fixture to deploy VLR token with a non-deployer account as owner
  async function deployWithCustomOwnerFixture() {
    const [deployer, owner, otherAccount] = await ethers.getSigners();

    const VLRFactory = await ethers.getContractFactory('VLR');
    const vlr = await VLRFactory.deploy(owner.address);

    return {
      vlr,
      deployer,
      owner,
      otherAccount,
    };
  }

  // Fixture to deploy VLR and test ERC20 token for recovery testing
  async function deployWithTestTokenFixture() {
    const { vlr, deployer, otherAccount } = await loadFixture(deployVLRFixture);

    // Deploy a custom ERC20 token for testing that includes the VLR token
    const VLRFactory = await ethers.getContractFactory('VLR');
    const testToken = await VLRFactory.deploy(deployer.address);

    // Get the initial supply as mint amount
    const mintAmount = await testToken.balanceOf(deployer.address);

    return {
      vlr,
      testToken,
      deployer,
      otherAccount,
      mintAmount,
    };
  }

  // Fixture to deploy VLR and advance time past the unlock timestamp
  async function deployVLRAndAdvanceTimeFixture() {
    const { vlr, deployer, otherAccount } = await loadFixture(deployVLRFixture);

    // Get the mint unlock timestamp from the contract
    const mintUnlockTimestamp = await vlr.MINT_UNLOCK_TIMESTAMP();

    // Advance time past the unlock timestamp
    await time.setNextBlockTimestamp(Number(mintUnlockTimestamp) + 1);

    return {
      vlr,
      deployer,
      otherAccount,
    };
  }

  describe('Timestamp Constants', function () {
    it('Should verify contract MINT_UNLOCK_TIMESTAMP represents November 15, 2025 at 12:00:00 UTC', async function () {
      const { vlr } = await loadFixture(deployVLRFixture);

      // 1. Get the timestamp constant from the contract
      const contractTimestamp = await vlr.MINT_UNLOCK_TIMESTAMP();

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
      const { vlr } = await loadFixture(deployVLRFixture);

      expect(await vlr.name()).to.equal('Velora');
      expect(await vlr.symbol()).to.equal('VLR');
    });

    it('Should set the right owner', async function () {
      const { vlr, deployer } = await loadFixture(deployVLRFixture);

      expect(await vlr.owner()).to.equal(deployer.address);
    });

    it('Should set a custom owner if specified', async function () {
      const { vlr, owner } = await loadFixture(deployWithCustomOwnerFixture);

      expect(await vlr.owner()).to.equal(owner.address);
    });

    it('Should mint the initial supply to the owner', async function () {
      const { vlr, deployer } = await loadFixture(deployVLRFixture);

      expect(await vlr.balanceOf(deployer.address)).to.equal(INITIAL_SUPPLY);
      expect(await vlr.totalSupply()).to.equal(INITIAL_SUPPLY);
    });

    it('Should mint the initial supply to a custom owner', async function () {
      const { vlr, owner } = await loadFixture(deployWithCustomOwnerFixture);

      expect(await vlr.balanceOf(owner.address)).to.equal(INITIAL_SUPPLY);
    });

    it('Should revert if owner is zero address', async function () {
      const VLRFactory = await ethers.getContractFactory('VLR');

      await expect(
        VLRFactory.deploy(ZeroAddress),
      ).to.be.revertedWithCustomError(VLRFactory, 'OwnableInvalidOwner');
    });
  });

  describe('Minting', function () {
    it('Should allow owner to mint after unlock time', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      await expect(vlr.mint(otherAccount.address, TEST_AMOUNT))
        .to.emit(vlr, 'TokensMinted')
        .withArgs(otherAccount.address, TEST_AMOUNT);

      expect(await vlr.balanceOf(otherAccount.address)).to.equal(TEST_AMOUNT);
    });

    it('Should update mintingAllowedAfter after minting', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      // Get the state before minting
      const beforeAllowed = await vlr.mintingAllowedAfter();

      // Perform the mint
      await vlr.mint(otherAccount.address, TEST_AMOUNT);

      // Verify the updated mintingAllowedAfter
      const afterAllowed = await vlr.mintingAllowedAfter();
      expect(afterAllowed).to.not.equal(beforeAllowed);

      const latestBlock = await ethers.provider.getBlock('latest');
      expect(afterAllowed).to.equal(
        BigInt(latestBlock?.timestamp || 0) + MINT_COOLDOWN,
      );
    });

    it('Should revert if minting before unlock time', async function () {
      const { vlr, otherAccount } = await loadFixture(deployVLRFixture);

      await expect(
        vlr.mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(vlr, 'MintingTimelockActive');
    });

    it('Should revert if amount exceeds annual mint cap', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      // Calculate max mint amount (2% of total supply)
      const maxMintAmount = (INITIAL_SUPPLY * MINT_CAP) / 100n;
      const excessAmount = maxMintAmount + 1n;

      await expect(
        vlr.mint(otherAccount.address, excessAmount),
      ).to.be.revertedWithCustomError(vlr, 'AnnualMintLimitExceeded');
    });

    it('Should mint exactly the max cap amount without reverting', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      // Calculate max mint amount (2% of total supply)
      const maxMintAmount = await vlr.getMaxMintAmount();

      await expect(vlr.mint(otherAccount.address, maxMintAmount))
        .to.emit(vlr, 'TokensMinted')
        .withArgs(otherAccount.address, maxMintAmount);

      expect(await vlr.balanceOf(otherAccount.address)).to.equal(maxMintAmount);
    });

    it('Should revert if destination is zero address', async function () {
      const { vlr, testToken, deployer, mintAmount } = await loadFixture(
        deployWithTestTokenFixture,
      );

      await testToken.transfer(vlr.target, mintAmount);

      // Now the contract checks for zero address in the destination parameter
      await expect(
        vlr.recoverERC20(testToken.target, ZeroAddress, mintAmount),
      ).to.be.revertedWithCustomError(vlr, 'ZeroAddressNotAllowed');
    });

    it('Should revert if non-owner tries to mint', async function () {
      const { vlr, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      await expect(
        vlr.connect(otherAccount).mint(otherAccount.address, TEST_AMOUNT),
      )
        .to.be.revertedWithCustomError(vlr, 'OwnableUnauthorizedAccount')
        .withArgs(otherAccount.address);
    });
  });

  describe('getMaxMintAmount', function () {
    it('Should return the correct max mint amount', async function () {
      const { vlr } = await loadFixture(deployVLRFixture);

      const expectedMaxMint = (INITIAL_SUPPLY * MINT_CAP) / 100n;
      expect(await vlr.getMaxMintAmount()).to.equal(expectedMaxMint);
    });

    it('Should update max mint amount when total supply changes', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      // Get initial max mint
      const initialMaxMint = await vlr.getMaxMintAmount();

      // Mint some tokens
      await vlr.mint(otherAccount.address, TEST_AMOUNT);

      // Calculate new expected max mint
      const newTotalSupply = INITIAL_SUPPLY + TEST_AMOUNT;
      const expectedNewMaxMint = (newTotalSupply * MINT_CAP) / 100n;

      expect(await vlr.getMaxMintAmount()).to.equal(expectedNewMaxMint);
      expect(await vlr.getMaxMintAmount()).to.be.gt(initialMaxMint);
    });
  });

  describe('Token Recovery', function () {
    it('Should allow owner to recover ERC20 tokens', async function () {
      const { vlr, testToken, deployer, otherAccount, mintAmount } =
        await loadFixture(deployWithTestTokenFixture);

      // Send some test tokens to the VLR contract
      await testToken.transfer(vlr.target, mintAmount);
      expect(await testToken.balanceOf(vlr.target)).to.equal(mintAmount);

      // Recover the tokens
      await expect(
        vlr.recoverERC20(testToken.target, otherAccount.address, mintAmount),
      )
        .to.emit(vlr, 'TokenRecovered')
        .withArgs(testToken.target, mintAmount, otherAccount.address);

      // Check balances
      expect(await testToken.balanceOf(vlr.target)).to.equal(0);
      expect(await testToken.balanceOf(otherAccount.address)).to.equal(
        mintAmount,
      );
    });

    it('Should revert when trying to recover the base token', async function () {
      const { vlr, deployer, otherAccount } =
        await loadFixture(deployVLRFixture);

      await expect(
        vlr.recoverERC20(vlr.target, otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(vlr, 'CannotRecoverBaseToken');
    });

    it('Should revert if recovery destination is zero address', async function () {
      const { vlr, testToken, deployer, mintAmount } = await loadFixture(
        deployWithTestTokenFixture,
      );

      await testToken.transfer(vlr.target, mintAmount);

      // The contract checks for zero address in the destination parameter
      await expect(
        vlr.recoverERC20(testToken.target, ZeroAddress, mintAmount),
      ).to.be.revertedWithCustomError(vlr, 'ZeroAddressNotAllowed');
    });

    it('Should revert if token address is zero', async function () {
      const { vlr, otherAccount } = await loadFixture(deployVLRFixture);

      await expect(
        vlr.recoverERC20(ZeroAddress, otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(vlr, 'ZeroAddressNotAllowed');
    });

    it('Should revert if non-owner tries to recover tokens', async function () {
      const { vlr, testToken, otherAccount, mintAmount } = await loadFixture(
        deployWithTestTokenFixture,
      );

      await testToken.transfer(vlr.target, mintAmount);

      await expect(
        vlr
          .connect(otherAccount)
          .recoverERC20(testToken.target, otherAccount.address, mintAmount),
      )
        .to.be.revertedWithCustomError(vlr, 'OwnableUnauthorizedAccount')
        .withArgs(otherAccount.address);
    });

    it('Should revert if amount is zero', async function () {
      const { vlr, testToken, deployer, otherAccount, mintAmount } =
        await loadFixture(deployWithTestTokenFixture);

      await testToken.transfer(vlr.target, mintAmount);

      // The contract now checks for zero amounts
      await expect(
        vlr.recoverERC20(testToken.target, otherAccount.address, 0),
      ).to.be.revertedWithCustomError(vlr, 'ZeroAmountNotAllowed');
    });
  });

  describe('Interface Support', function () {
    it('Should support IERC165 interface', async function () {
      const { vlr } = await loadFixture(deployVLRFixture);

      const IERC165_ID = '0x01ffc9a7';
      expect(await vlr.supportsInterface(IERC165_ID)).to.be.true;
    });

    it('Should support IERC20 interface', async function () {
      const { vlr } = await loadFixture(deployVLRFixture);

      const IERC20_ID = '0x36372b07';
      expect(await vlr.supportsInterface(IERC20_ID)).to.be.true;
    });

    it('Should support ERC20Permit interface', async function () {
      const { vlr } = await loadFixture(deployVLRFixture);

      const ERC20PERMIT_ID = '0x9d8ff7da';
      expect(await vlr.supportsInterface(ERC20PERMIT_ID)).to.be.true;
    });

    it('Should not support random interface ID', async function () {
      const { vlr } = await loadFixture(deployVLRFixture);

      const RANDOM_ID = '0x12345678';
      expect(await vlr.supportsInterface(RANDOM_ID)).to.be.false;
    });
  });

  // New test suite for ERC20Permit functionality
  describe('ERC20Permit Functionality', function () {
    it('Should allow approvals via permit', async function () {
      const { vlr, deployer, otherAccount } =
        await loadFixture(deployVLRFixture);

      const value = ethers.parseEther('10');
      const deadline = ethers.MaxUint256;

      // Get the current nonce for the owner
      const nonce = await vlr.nonces(deployer);

      // Get domain separator
      const domain = {
        name: await vlr.name(),
        version: '1',
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await vlr.getAddress(),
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
        await vlr.allowance(deployer.address, otherAccount.address),
      ).to.equal(0);

      // Execute the permit function
      await vlr.permit(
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
        await vlr.allowance(deployer.address, otherAccount.address),
      ).to.equal(value);

      // Nonce should be incremented
      expect(await vlr.nonces(deployer)).to.equal(nonce + 1n);
    });

    it('Should revert permit with invalid signature', async function () {
      const { vlr, deployer, otherAccount } =
        await loadFixture(deployVLRFixture);

      const value = ethers.parseEther('10');
      const deadline = ethers.MaxUint256;
      const invalidSig = {
        v: 27,
        r: '0x0000000000000000000000000000000000000000000000000000000000000001',
        s: '0x0000000000000000000000000000000000000000000000000000000000000002',
      };

      // Try to execute permit with invalid signature
      await expect(
        vlr.permit(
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
      const { vlr, deployer, otherAccount } =
        await loadFixture(deployVLRFixture);

        const value = ethers.parseEther('10');
      
        // Get the current block timestamp
        const latestBlock = await ethers.provider.getBlock('latest');
        const blockTimestamp = latestBlock?.timestamp || 0;
        
        // Use a deadline that is definitely in the past relative to the block timestamp
        const pastDeadline = blockTimestamp - 86400; // 1 day before current block timestamp

      // Get the current nonce for the owner
      const nonce = await vlr.nonces(deployer);

      // Get domain separator
      const domain = {
        name: await vlr.name(),
        version: '1',
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await vlr.getAddress(),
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
        vlr.permit(
          deployer.address,
          otherAccount.address,
          value,
          pastDeadline,
          sig.v,
          sig.r,
          sig.s,
        ),
      ).to.be.revertedWithCustomError(vlr, 'ERC2612ExpiredSignature');
    });
  });

  describe('ERC20 Standard Functionality', function () {
    it('Should allow burning of tokens', async function () {
      const { vlr, deployer } = await loadFixture(deployVLRFixture);

      await expect(vlr.burn(TEST_AMOUNT))
        .to.emit(vlr, 'Transfer')
        .withArgs(deployer.address, ZeroAddress, TEST_AMOUNT);

      expect(await vlr.balanceOf(deployer.address)).to.equal(
        INITIAL_SUPPLY - TEST_AMOUNT,
      );
      expect(await vlr.totalSupply()).to.equal(INITIAL_SUPPLY - TEST_AMOUNT);
    });
  });

  describe('Time and Mint Restriction Interactions', function () {
    it('Should allow minting again after cooldown period', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      // First mint
      await vlr.mint(otherAccount.address, TEST_AMOUNT);

      // Try minting again immediately (should fail)
      await expect(
        vlr.mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(vlr, 'MintingTimelockActive');

      // Advance time by cooldown period
      const nextMintTime = await vlr.mintingAllowedAfter();
      await time.setNextBlockTimestamp(Number(nextMintTime) + 1);

      // Should be able to mint again
      await expect(vlr.mint(otherAccount.address, TEST_AMOUNT))
        .to.emit(vlr, 'TokensMinted')
        .withArgs(otherAccount.address, TEST_AMOUNT);
    });

    it('Should allow minting exactly at the unlock timestamp', async function () {
      const { vlr, deployer, otherAccount } =
        await loadFixture(deployVLRFixture);

      // Get the unlock timestamp
      const unlockTimestamp = await vlr.MINT_UNLOCK_TIMESTAMP();

      // Try to mint 1 second before unlock (should fail)
      await time.setNextBlockTimestamp(Number(unlockTimestamp) - 1);
      await expect(
        vlr.mint(otherAccount.address, TEST_AMOUNT),
      ).to.be.revertedWithCustomError(vlr, 'MintingTimelockActive');

      // Set time to exactly the unlock timestamp
      await time.setNextBlockTimestamp(Number(unlockTimestamp));

      // Minting should now succeed exactly at the unlock timestamp
      await expect(vlr.mint(otherAccount.address, TEST_AMOUNT))
        .to.emit(vlr, 'TokensMinted')
        .withArgs(otherAccount.address, TEST_AMOUNT);

      expect(await vlr.balanceOf(otherAccount.address)).to.equal(TEST_AMOUNT);
    });

    it('Should compound the mint cap over multiple years', async function () {
      const { vlr, deployer, otherAccount } = await loadFixture(
        deployVLRAndAdvanceTimeFixture,
      );

      // First year
      const maxMintYear1 = await vlr.getMaxMintAmount();
      await vlr.mint(otherAccount.address, maxMintYear1);

      // Advance time by cooldown period
      let nextMintTime = await vlr.mintingAllowedAfter();
      await time.setNextBlockTimestamp(Number(nextMintTime) + 1);

      // Second year - max mint should be higher due to increased total supply
      const maxMintYear2 = await vlr.getMaxMintAmount();
      expect(maxMintYear2).to.be.gt(maxMintYear1);

      await vlr.mint(otherAccount.address, maxMintYear2);

      // Total minted over two years
      const totalMinted = maxMintYear1 + maxMintYear2;
      expect(await vlr.balanceOf(otherAccount.address)).to.equal(totalMinted);
    });
  });
});
