import { compileCatalog } from '@fictjs/i18n-tools'
const english = {
  title: 'Cart',
  name: 'Name',
  items: '{count, plural, one {# item} other {# items}}',
  terms: 'Read <link>the terms</link>',
}
export const catalogs = {
  en: { common: compileCatalog(english) },
  'az-Arab': { common: compileCatalog(english) },
  'zh-CN': {
    common: compileCatalog({
      title: '购物车',
      name: '姓名',
      items: '{count, number} 件商品',
      terms: '<link>条款</link>，请阅读',
    }),
  },
  ar: {
    common: compileCatalog({
      title: 'السلة',
      name: 'الاسم',
      items: '{count, number} منتجات',
      terms: 'اقرأ <link>الشروط</link>',
    }),
  },
}
