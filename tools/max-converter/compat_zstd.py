# SPDX-FileCopyrightText: 2026 3SI Studio
# SPDX-License-Identifier: GPL-3.0-or-later
import io
import zstandard as zstd
from maxdrop.reader import cfb

def install():
    base=cfb.CompoundFile
    old_exists,old_open=base.exists,base.open
    def find(self,n):
        if old_exists(self,n): return None
        k=base._key(n)+'_compressed'
        return k if old_exists(self,k) else None
    def has(self,n):
        return old_exists(self,n) or find(self,n) is not None
    def read(self,n,decompress=True,max_size=cfb.DEFAULT_MAX_DECOMPRESSED):
        k=find(self,n)
        if not k:return old_open(self,n,decompress,max_size)
        stream=old_open(self,k,False,max_size)
        if stream.read(0,6)!=b'\xff\xff\x28\xb5\x2f\xfd':
            raise ValueError('unexpected compression: '+k)
        if not decompress:
            stream.compressed=True
            return stream
        sz=0
        data=io.BytesIO()
        with zstd.ZstdDecompressor(max_window_size=128*1024*1024).stream_reader(stream.view(2),read_across_frames=True) as reader:
            while block:=reader.read(1<<20):
                sz+=len(block)
                if sz>min(max_size,2*1024**3):raise ValueError('stream too large')
                data.write(block)
        # Streamed MAX roots use an open-ended sentinel. Limit them to the decoded stream.
        header=data.getbuffer()[:14].tobytes()
        if header[2:6]==b'\xff'*4 and sz<2**31:
            if k in ('classdirectory3_compressed','dlldirectory_compressed','config_compressed'):
                return cfb.Stream(n,memoryview(data.getvalue())[6:],((0,sz-6),),sz-6,compressed=True)
            data.seek(2)
            data.write((sz | (1<<31)).to_bytes(4,'little'))
        elif header[2:6]==b'\x01\0\0\0' and header[6:14]==b'\xff'*8:
            data.seek(2)
            data.write(bytes(4))
            data.write((sz | (1<<63)).to_bytes(8,'little'))
        return cfb.Stream(n,memoryview(data.getvalue()),((0,sz),),sz,compressed=True)
    base.exists,base.open=has,read


