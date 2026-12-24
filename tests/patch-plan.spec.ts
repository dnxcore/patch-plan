import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { Deployment } from '../web/src/chain/deployment.ts';

const network = process.env.VITE_NETWORK ?? 'testnet';
const deployment = JSON.parse(readFileSync(`deployments/${network}.json`, 'utf8')) as Deployment;
const code = (hash: string) => `${hash.slice(0, 8)}…${hash.slice(-4)}`;
const { till_v1, till_v2, till_v3 } = deployment.wasm;

/** Fails the test on any uncaught page error. */
function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test('the recorded run can be read without any key', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  for (const shop of deployment.record.finalShops.slice(0, 2)) {
    const till = page.getByTestId(`till-${shop.name}`);
    await expect(till.getByTestId('code-hash')).toHaveText(code(shop.codeHash));
    await expect(till.getByTestId('version')).toHaveText(String(shop.version));
    await expect(till.getByRole('button', { name: 'Coffee' })).toBeDisabled();
  }
  await page.getByRole('button', { name: 'Author' }).click();
  // Each recorded release shows the transaction that published it. A link on testnet, plain text
  // on a private network, which has no explorer.
  const published = deployment.record.transactions.filter((t) =>
    /^(Create the release contract|Publish release)/.test(t.step),
  );
  expect(published).toHaveLength(3);
  for (const { hash } of published) {
    await expect(page.getByRole('cell', { name: code(hash) })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Shop owner' }).click();
  await page.getByRole('button', { name: 'Connect Freighter instead' }).click();
  await expect(page.getByRole('alert')).toContainText('Freighter was not found');
  expect(errors).toEqual([]);
});

test('releases reach paid shops, a renewal upgrades, a security fix reaches everyone', async ({
  page,
}) => {
  const errors = watch(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start your own demo' }).click();

  const cafe = page.getByTestId('till-corner-cafe');
  const barn = page.getByTestId('till-book-barn');
  const note = page.getByTestId('note');

  await test.step('two tills on release 1, neither with a discount key', async () => {
    for (const till of [cafe, barn]) {
      await expect(till.getByTestId('version')).toHaveText('1', { timeout: 120_000 });
      await expect(till.getByTestId('code-hash')).toHaveText(code(till_v1));
      await expect(till.getByText('No discount key in this code')).toBeVisible();
    }
    await expect(cafe.getByTestId('book')).toContainText('total 12.00');
    await expect(barn.getByText('Lapsed')).toBeVisible();
    await expect(page.getByTestId('preview')).toContainText(
      'Will move: corner-cafe · stays: book-barn',
    );
  });

  await test.step('release 2 moves the paid shop and not the lapsed one', async () => {
    await page.getByRole('button', { name: 'Release version 2' }).click();
    await expect(page.getByTestId('tags')).toHaveText(
      ' Tags it wrote: corner-cafe. Not touched: book-barn.',
    );
    await expect(cafe.getByTestId('code-hash')).toHaveText(code(till_v2));
    await expect(cafe.getByRole('button', { name: '−10%' })).toBeVisible();
    await expect(barn.getByTestId('code-hash')).toHaveText(code(till_v1));
    await expect(barn.getByTestId('version')).toHaveText('1');
    await expect(barn.getByRole('button', { name: /^Renew/ })).toBeVisible();
  });

  await test.step('the new key works and the old sales are still there', async () => {
    await cafe.getByRole('button', { name: '−10%' }).click();
    await cafe.getByRole('button', { name: 'Coffee' }).click();
    await expect(cafe.getByTestId('book')).toContainText('2 sales · total 14.70');
  });

  await test.step('renewing pays and upgrades in one transaction', async () => {
    await barn.getByRole('button', { name: /^Renew/ }).click();
    await expect(note).toContainText('book-barn: renewed');
    await expect(page.getByTestId('tags')).toContainText('Tags it wrote: book-barn.');
    await expect(barn.getByTestId('code-hash')).toHaveText(code(till_v2));
    await expect(barn.getByTestId('book')).toContainText('total 7.50');
  });

  await test.step('a security fix reaches the shop that has lapsed again', async () => {
    await expect(barn.getByText('Lapsed')).toBeVisible();
    await page.getByRole('button', { name: 'Release version 3' }).click();
    await expect(page.getByTestId('tags')).toContainText('book-barn, corner-cafe');
    for (const till of [cafe, barn]) {
      await expect(till.getByTestId('code-hash')).toHaveText(code(till_v3));
    }
    await expect(barn.getByText('Lapsed')).toBeVisible();
    await cafe.getByRole('textbox', { name: 'Amount for corner-cafe' }).fill('-4');
    await cafe.getByRole('button', { name: 'Ring up' }).click();
    await expect(cafe.getByRole('alert')).toContainText('more than zero');
  });

  await test.step('an owner can add a shop, then leave with the code they have', async () => {
    await page.getByRole('button', { name: 'Shop owner' }).click();
    await page.getByRole('textbox', { name: 'Shop name' }).fill('flower-cart');
    await page.getByRole('button', { name: 'Pay and open the shop' }).click();
    const cart = page.getByTestId('till-flower-cart');
    await expect(cart.getByTestId('code-hash')).toHaveText(code(till_v3));
    await cart.getByRole('button', { name: /Leave the service/ }).click();
    await cart.getByRole('button', { name: 'Yes, leave' }).click();
    await expect(cart.getByText('Left the service')).toBeVisible();
    await expect(cart.getByText('no tag: fixed for good')).toBeVisible();
  });

  await test.step('a release that reaches for the owner’s money is not signed', async () => {
    await page.getByRole('button', { name: 'Author' }).click();
    await page.getByRole('button', { name: 'Read every till’s code from the ledger' }).click();
    const cafeRow = page.getByRole('row').filter({ hasText: 'corner-cafe' });
    await expect(cafeRow).toContainText(code(till_v3));
    await page.getByRole('textbox', { name: 'Wasm hash' }).fill(deployment.wasm.till_greedy);
    await page.getByRole('textbox', { name: 'Release note' }).fill('Totally harmless');
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(note).toContainText('Your release is published');
    // The table re-reads the ledger rather than keep showing the earlier hash.
    await expect(cafeRow).toContainText(code(deployment.wasm.till_greedy));
    await page.getByRole('button', { name: 'Counter' }).click();
    await expect(cafe.getByTestId('code-hash')).toHaveText(code(deployment.wasm.till_greedy));
    const wallet = await cafe.getByText(/^Wallet:/).textContent();
    await cafe.getByRole('button', { name: 'Coffee' }).click();
    await expect(cafe.getByRole('alert')).toContainText('Not signed');
    await expect(cafe.getByText(/^Wallet:/)).toHaveText(wallet!);
    await expect(cafe.getByTestId('book')).toContainText('2 sales · total 14.70');
  });

  await test.step('the author sees every release and shop', async () => {
    await page.getByRole('button', { name: 'Author' }).click();
    await expect(page.getByRole('row', { name: /Security fix/ })).toBeVisible();
    await page.getByRole('button', { name: /Read every till/ }).click();
    await expect(page.getByRole('row', { name: /flower-cart/ })).toContainText('(no tag)');
  });

  expect(errors).toEqual([]);
});
