# MelodifyAI 샘플 웹

모노 WAV 파일을 업로드하고 반음 이동 값을 선택해 MusicXML 악보를 내려받는 Vercel용 웹입니다. `requirements.txt`는 [PyPI에 배포된 MelodifyAI 라이브러리 0.2.0](https://pypi.org/project/melodifyai-music-toolkit/0.2.0/)을 설치합니다. Python의 import 이름은 `music_toolkit`입니다.

## 로컬 실행

Python 3.12 가상환경을 활성화한 뒤 프로젝트 루트에서 실행합니다.

```sh
python -m pip install -r requirements.txt
python dev.py
```

브라우저에서 `http://127.0.0.1:4173`을 엽니다. Vercel CLI로는 프로젝트 루트에서 `vercel deploy`로 미리보기 배포를 만들 수 있습니다.

## 입력과 예제

- 길이 30초 이하, 크기 4 MB 이하, 샘플레이트 8~96 kHz인 모노 PCM WAV를 지원합니다.
- 피아노 화음 예제는 [Meta Piano](https://github.com/facebookincubator/Meta-open-sound/tree/main/systems/instruments/meta-piano)의 CC0 단음 C4·E4·G4를 겹친 샘플입니다. `+2`를 선택하면 레4·파♯4·라4가 검출된 결과를 내려받을 수 있습니다.
- 업로드와 결과 파일은 변환 중에만 임시 디렉터리에 저장합니다.
