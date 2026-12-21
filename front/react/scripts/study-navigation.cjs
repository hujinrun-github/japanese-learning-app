// The legacy scenarios name the destination. Follow the same visible navigation
// as the learner, including the mobile dock and the pause link while in focus.
module.exports = async function studyNavigation(page, name) {
  const library = { 单词: '车站单词', 单练: '分步练习', 海边之约: '海边之约', 读听自习室: '读听自习室' }
  const destinations = { 今日: '/', 回顾: '/study?view=review', 成果: '/study?view=stats' }
  if (name in library || name in destinations) {
    await page.locator('.coast main').first().waitFor()
    for (let i = 0; i < 4 && (await page.locator('.coast-focus').isVisible()); i++) {
      await page.locator('.coast-focus a').first().click()
    }
    const path = destinations[name] || '/study?view=solo'
    await page
      .locator('nav:visible a[href="' + path + '"]')
      .first()
      .click()
    if (name in library) await page.getByRole('button', { name: library[name], exact: true }).first().click()
    return
  }
  if (name === '月夜' || name === '海岸') return page.locator('.focus-look').click()
  if (name === '自选材料') return page.getByRole('link', { name, exact: true }).first().click()
  return page.getByRole('button', { name, exact: true }).first().click()
}
