export function userError(error:unknown):string {
  if(error instanceof SyntaxError)return '파일 형식을 읽지 못했습니다. 올바른 JSON 파일인지 확인해 주세요.';
  if(error instanceof Error) {
    if(error.name==='ZodError')return '파일에 필요한 검사 정보가 없거나 형식이 다릅니다. PatchScope에서 저장한 파일인지 확인해 주세요.';
    if(error.name==='QuotaExceededError')return '브라우저 저장 공간이 부족합니다. 프로젝트를 내보낸 뒤 불필요한 기록을 정리해 주세요.';
    if(error.name==='SecurityError')return '브라우저가 이 작업을 허용하지 않았습니다. 사이트 권한을 확인해 주세요.';
    if(/failed to fetch|networkerror|load failed/i.test(error.message))return '연결하지 못했습니다. 인터넷 연결과 사이트 주소를 확인해 주세요.';
    if(/[가-힣]/.test(error.message))return error.message;
  }
  return '작업을 완료하지 못했습니다. 선택한 파일과 입력 내용을 확인한 뒤 다시 시도해 주세요.';
}
