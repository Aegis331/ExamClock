import { describe, expect, it } from 'vitest';
import { isAdminPath } from './admin-routing';

describe('管理后台路径', () => {
  it('只把后台页面路径识别为管理后台', () => {
    expect(isAdminPath('/admin')).toBe(true);
    expect(isAdminPath('/admin/')).toBe(true);
    expect(isAdminPath('/')).toBe(false);
    expect(isAdminPath('/administrator')).toBe(false);
  });
});
