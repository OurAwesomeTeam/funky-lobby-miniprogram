// Static form enums only. User-visible app data comes from cloud functions.

const USER = {
  nickName: '',
  initial: '·',
  avatar: null,
  registered: 0,
  favorites: 0,
};

const HEART_GENDERS = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
  { value: 'private', label: '暂不公开' },
];
const HEART_SEEKING = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
];
const HEART_AGE_RANGES = ['<22', '22–25', '26–28', '29–31', '32–35', '35+'];
const HEART_INCOMES = ['暂不公开', '<10k', '10–25k', '25–50k', '50k+'];

module.exports = {
  USER,
  HEART_GENDERS, HEART_SEEKING, HEART_AGE_RANGES, HEART_INCOMES,
};
