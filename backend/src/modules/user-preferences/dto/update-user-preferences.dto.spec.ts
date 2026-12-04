import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateUserPreferencesDto } from './update-user-preferences.dto';

const errorsOf = async (body: object) => (await validate(plainToInstance(UpdateUserPreferencesDto, body))).map((e) => e.property);

describe('UpdateUserPreferencesDto', () => {
  it("themeMode nhận 'light' | 'dark' | 'system'", async () => {
    for (const m of ['light', 'dark', 'system']) expect(await errorsOf({ themeMode: m })).toEqual([]);
  });
  it('themeMode lạ -> lỗi', async () => {
    expect(await errorsOf({ themeMode: 'auto' })).toEqual(['themeMode']);
  });
  it('primaryColor: HEX hoặc null', async () => {
    expect(await errorsOf({ primaryColor: '#722ed1' })).toEqual([]);
    expect(await errorsOf({ primaryColor: null })).toEqual([]);
    expect(await errorsOf({ primaryColor: 'red' })).toEqual(['primaryColor']);
  });

  it('GĐ C: fontSize chỉ 13/14/15/16/18 hoặc null; density/sidebarTheme theo danh sách', async () => {
    expect(await errorsOf({ fontSize: 16, density: 'compact', sidebarTheme: 'primary' })).toEqual([]);
    expect(await errorsOf({ fontSize: null })).toEqual([]);
    expect(await errorsOf({ fontSize: 17 })).toEqual(['fontSize']);
    expect(await errorsOf({ density: 'tight' })).toEqual(['density']);
    expect(await errorsOf({ sidebarTheme: 'blue' })).toEqual(['sidebarTheme']);
  });
});
