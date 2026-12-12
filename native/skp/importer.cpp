#include <SketchUpAPI/sketchup.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <unordered_map>
#include <set>
#include <thread>
#include <vector>

using Json = nlohmann::json;
namespace fs = std::filesystem;

static void check(SUResult result, const char* operation) {
  if (result != SU_ERROR_NONE) throw std::runtime_error(std::string(operation) + " (SDK " + std::to_string(result) + ")");
}
#define CHECK(call) check((call), #call)

template<class T, class R, class Count, class Get>
static std::vector<T> list(R ref, Count count, Get get) {
  size_t n = 0;
  CHECK(count(ref, &n));
  std::vector<T> items(n);
  if (n) { CHECK(get(ref, n, items.data(), &n)); items.resize(n); }
  return items;
}

struct MeshHelper {
  SUMeshHelperRef ref{};
  explicit MeshHelper(SUFaceRef face) { CHECK(SUMeshHelperCreate(&ref, face)); }
  ~MeshHelper() { SUMeshHelperRelease(&ref); }
};
struct Image {
  SUImageRepRef ref{};
  Image() { CHECK(SUImageRepCreate(&ref)); }
  ~Image() { SUImageRepRelease(&ref); }
};
template<class R, class Get> static std::string label(R ref, Get get) {
  SUStringRef str{};
  CHECK(SUStringCreate(&str));
  size_t n = 0;
  get(ref, &str);
  SUStringGetUTF8Length(str, &n);
  std::vector<char> buf(n + 1);
  SUStringGetUTF8(str, buf.size(), buf.data(), &n);
  SUStringRelease(&str);
  return buf.data();
}

using Vertex = std::array<float, 8>;
struct VertexHash {
  size_t operator()(const Vertex& v) const {
    size_t h = 0;
    for (float f : v) h ^= std::hash<float>{}(f) + 0x9e3779b9 + (h << 6) + (h >> 2);
    return h;
  }
};
struct Batch {
  std::vector<Vertex> vertices;
  std::vector<uint32_t> indices;
  std::unordered_map<Vertex,uint32_t,VertexHash> unique;
  uint32_t index(const Vertex& vertex) {
    auto [entry, inserted] = unique.emplace(vertex, vertices.size());
    if (inserted) vertices.push_back(vertex);
    return entry->second;
  }
};

class Exporter {
  fs::path dir;
  Json doc;
  std::map<std::tuple<void*, bool, bool>, int> materials;
  std::map<void*, size_t> sourceMaterialIds;
  SUColor frontColor{255,255,255,255}, backColor{204,204,204,255};
  std::map<void*, int> textures;
  std::map<void*, std::array<double,2>> uvScale;
  std::map<void*, bool> layers;
  std::map<std::pair<void*,void*>,int> meshes;
  std::map<void*,int> edgeMeshes;
  Json edgeDoc;
  std::ofstream edgeBin;
  size_t edgeBytes = 0;
  std::set<std::string> warnings;
  std::ofstream bin;
  size_t bytes = 0;
  size_t triangles = 0;

  int append(const char* collection, Json item) {
    auto& arr = doc[collection];
    int index = static_cast<int>(arr.size());
    arr.push_back(std::move(item));
    return index;
  }

  bool visible(SUDrawingElementRef drawing) {
    bool hidden = false;
    CHECK(SUDrawingElementGetHidden(drawing, &hidden));
    if (hidden) return false;
    SULayerRef layer{};
    if (SUDrawingElementGetLayer(drawing, &layer) != SU_ERROR_NONE) return true;
    auto hit = layers.find(layer.ptr);
    if (hit != layers.end()) return hit->second;
    bool show = true;
    CHECK(SULayerGetVisibility(layer, &show));
    SULayerFolderRef folder{};
    SULayerGetParentLayerFolder(layer, &folder);
    while (show && folder.ptr) {
      CHECK(SULayerFolderGetVisibility(folder, &show));
      SULayerFolderRef parent{};
      SULayerFolderGetParentLayerFolder(folder, &parent);
      folder = parent;
    }
    return layers[layer.ptr] = show;
  }

  int texture(SUTextureRef tex, const std::string& name) {
    auto hit = textures.find(tex.ptr);
    if (hit != textures.end()) return hit->second;
    Image img;
    int index = -1;
    auto file = "texture-" + std::to_string(textures.size()) + ".png";
    if (SUTextureGetColorizedImageRep(tex, &img.ref) == SU_ERROR_NONE &&
        SUImageRepSaveToFile(img.ref, (dir / file).u8string().c_str()) == SU_ERROR_NONE) {
      int image = append("images", {{"uri",file}});
      index = append("textures", {{"source",image}});
    } else warnings.insert("无法解码贴图：" + name);
    return textures[tex.ptr] = index;
  }

  int material(SUMaterialRef mat, bool doubleSided, bool backside) {
    auto key = std::make_tuple(mat.ptr, doubleSided, backside && !mat.ptr);
    auto hit = materials.find(key);
    if (hit != materials.end()) return hit->second;
    std::string name = mat.ptr ? label(mat, SUMaterialGetName) : "默认材质";
    SUColor color = backside ? backColor : frontColor;
    double opacity = 1;
    bool alpha = false;
    Json pbr = {{"metallicFactor",0},{"roughnessFactor",1}};
    if (mat.ptr) {
      SUMaterialGetColor(mat, &color);
      bool usesOpacity = false;
      if (SUMaterialGetUseOpacity(mat,&usesOpacity) == SU_ERROR_NONE && usesOpacity)
        CHECK(SUMaterialGetOpacity(mat,&opacity));
      SUTextureRef tex{};
      if (SUMaterialGetTexture(mat, &tex) == SU_ERROR_NONE) {
        int i = texture(tex, name);
        if (i >= 0) {
          pbr["baseColorTexture"] = {{"index",i}};
          color = {255,255,255,255};
          SUTextureGetUseAlphaChannel(tex,&alpha);
          size_t w,h;
          double s,t;
          CHECK(SUTextureGetDimensions(tex,&w,&h,&s,&t));
          uvScale[mat.ptr] = {s,t};
        }
      }
      SUMaterialWorkflow workflow{};
      if (SUMaterialGetWorkflow(mat,&workflow) == SU_ERROR_NONE && workflow != SUMaterialWorkflow_Classic)
        warnings.insert("仅导入基础颜色和贴图：" + name);
    }
    auto linear = [](int c) { double s=c/255.; return s<=0.04045?s/12.92:std::pow((s+.055)/1.055,2.4); };
    pbr["baseColorFactor"] = {linear(color.red),linear(color.green),linear(color.blue),opacity};
    Json item = {{"name",name},{"doubleSided",doubleSided},{"pbrMetallicRoughness",pbr}};
    if (mat.ptr) {
      auto source = sourceMaterialIds.emplace(mat.ptr, sourceMaterialIds.size()).first;
      item["extras"]["yianSkpMaterialId"] = source->second;
    }
    if (alpha || opacity < 1) item["alphaMode"] = "BLEND";
    return materials[key] = append("materials",std::move(item));
  }

  int view(const void* data, size_t length, int target, int stride=0) {
    if (!bin.is_open() || bytes + length > 32*1024*1024) {
      if (bin.is_open()) bin.close();
      auto name = "geometry-" + std::to_string(doc["buffers"].size()) + ".bin";
      bin.open(dir / name, std::ios::binary);
      bytes = 0;
      append("buffers",{{"uri",name},{"byteLength",0}});
    }
    Json v = {{"buffer",doc["buffers"].size()-1},{"byteOffset",bytes},{"byteLength",length},{"target",target}};
    if (stride) v["byteStride"] = stride;
    bin.write(static_cast<const char*>(data), length);
    bytes += length;
    doc["buffers"].back()["byteLength"] = bytes;
    return append("bufferViews", std::move(v));
  }

  void flush(Batch& batch, int mat, Json& primitives) {
    if (batch.indices.empty()) return;
    int vertices = view(batch.vertices.data(), batch.vertices.size()*sizeof(Vertex),34962,sizeof(Vertex));
    int elements = view(batch.indices.data(),batch.indices.size()*4,34963);
    auto low = batch.vertices.front(), high = low;
    for (const auto& v : batch.vertices) for (int i=0;i<3;++i) {
      low[i]=std::min(low[i],v[i]); high[i]=std::max(high[i],v[i]);
    }
    Json attr = {{"bufferView",vertices},{"componentType",5126},{"count",batch.vertices.size()},{"type","VEC3"}};
    Json pos = attr;
    pos["min"] = {low[0],low[1],low[2]}; pos["max"]={high[0],high[1],high[2]};
    int p=append("accessors",pos);
    attr["byteOffset"]=12;
    int n=append("accessors",attr);
    attr["byteOffset"]=24; attr["type"]="VEC2";
    int uv=append("accessors",attr);
    int indices=append("accessors",{{"bufferView",elements},{"componentType",5125},{"type","SCALAR"},{"count",batch.indices.size()}});
    primitives.push_back({{"attributes",{{"POSITION",p},{"NORMAL",n},{"TEXCOORD_0",uv}}},{"indices",indices},{"material",mat}});
    triangles += batch.indices.size()/3;
    batch = {};
  }

  int geometry(SUEntitiesRef entities, SUMaterialRef inherited) {
    auto key=std::make_pair(entities.ptr,inherited.ptr);
    auto cached=meshes.find(key);
    if (cached!=meshes.end()) return cached->second;
    std::map<int,Batch> batches;
    Json primitives = Json::array();
    std::vector<SUPoint3D> points, stq;
    std::vector<SUVector3D> normals;
    std::vector<size_t> indices;
    std::vector<uint32_t> mapped;
    for (auto face : list<SUFaceRef>(entities,SUEntitiesGetNumFaces,SUEntitiesGetFaces)) {
      if (!visible(SUFaceToDrawingElement(face))) continue;
      MeshHelper mesh(face);
      size_t nv=0, nt=0, count=0;
      CHECK(SUMeshHelperGetNumVertices(mesh.ref,&nv));
      CHECK(SUMeshHelperGetNumTriangles(mesh.ref,&nt));
      if (!nv || !nt) continue;
      points.resize(nv); normals.resize(nv); stq.resize(nv); indices.resize(3*nt); mapped.resize(nv);
      CHECK(SUMeshHelperGetVertices(mesh.ref,nv,points.data(),&count));
      CHECK(SUMeshHelperGetNormals(mesh.ref,nv,normals.data(),&count));
      CHECK(SUMeshHelperGetVertexIndices(mesh.ref,indices.size(),indices.data(),&count));
      SUMaterialRef front{}, back{};
      SUFaceGetFrontMaterial(face,&front); SUFaceGetBackMaterial(face,&back);
      const auto effectiveFront = front.ptr ? front : inherited;
      const auto effectiveBack = back.ptr ? back : inherited;
      bool paintBack = effectiveFront.ptr != effectiveBack.ptr || back.ptr ||
        (!effectiveFront.ptr && (frontColor.red != backColor.red || frontColor.green != backColor.green || frontColor.blue != backColor.blue));
      auto side = [&](SUMaterialRef explicitMat, bool backside) {
        auto mat = explicitMat.ptr ? explicitMat : inherited;
        int id = material(mat,!paintBack,backside);
        auto& batch = batches[id];
        auto scale = std::array<double,2>{1,1};
        if (!explicitMat.ptr && uvScale.count(mat.ptr)) scale=uvScale.at(mat.ptr);
        if (backside) CHECK(SUMeshHelperGetBackSTQCoords(mesh.ref,nv,stq.data(),&count));
        else CHECK(SUMeshHelperGetFrontSTQCoords(mesh.ref,nv,stq.data(),&count));
        for (size_t i=0;i<nv;++i) {
          auto p=points[i]; auto n=normals[i]; auto uv=stq[i];
          double q = uv.z == 0 ? 1 : uv.z, sign=backside?-1:1;
          Vertex v={float(p.x),float(p.y),float(p.z),float(n.x*sign),float(n.y*sign),float(n.z*sign),
                    float(uv.x/q*scale[0]),float(1-uv.y/q*scale[1])};
          if (!std::all_of(v.begin(),v.end(),[](float f){return std::isfinite(f);}))
            throw std::runtime_error("Non-finite mesh coordinate");
          mapped[i]=batch.index(v);
        }
        for (size_t i=0;i<indices.size();i+=3) {
          batch.indices.push_back(mapped.at(indices[i]));
          batch.indices.push_back(mapped.at(indices[i+(backside?2:1)]));
          batch.indices.push_back(mapped.at(indices[i+(backside?1:2)]));
        }
        if (batch.vertices.size()>=128000 || batch.indices.size()>=768000) flush(batch,id,primitives);
      };
      side(front,false);
      if (paintBack) side(back,true);
    }
    for (auto& [id,batch] : batches) flush(batch,id,primitives);
    return meshes[key] = primitives.empty() ? -1 : append("meshes",{{"primitives",primitives}});
  }

  int edgeGeometry(SUEntitiesRef entities) {
    auto [cached, inserted] = edgeMeshes.emplace(entities.ptr, -1);
    if (!inserted) return cached->second;
    size_t count = 0;
    CHECK(SUEntitiesGetNumEdges(entities,false,&count));
    if (!count) return -1;
    std::vector<SUEdgeRef> edges(count);
    CHECK(SUEntitiesGetEdges(entities,false,count,edges.data(),&count));
    using Position = std::array<float,3>;
    std::vector<Position> positions;
    Position low{}, high{};
    for (size_t index = 0; index < count; ++index) {
      auto edge = edges[index];
      bool soft = false;
      CHECK(SUEdgeGetSoft(edge,&soft));
      if (soft || !visible(SUEdgeToDrawingElement(edge))) continue;
      SUVertexRef endpoints[2]{};
      CHECK(SUEdgeGetStartVertex(edge,&endpoints[0]));
      CHECK(SUEdgeGetEndVertex(edge,&endpoints[1]));
      for (auto vertex : endpoints) {
        SUPoint3D point{};
        CHECK(SUVertexGetPosition(vertex,&point));
        Position position{float(point.x),float(point.y),float(point.z)};
        if (!std::all_of(position.begin(),position.end(),[](float value){return std::isfinite(value);}))
          throw std::runtime_error("Non-finite edge coordinate");
        if (positions.empty()) low = high = position;
        for (size_t axis = 0; axis < 3; ++axis) {
          low[axis] = std::min(low[axis],position[axis]);
          high[axis] = std::max(high[axis],position[axis]);
        }
        positions.push_back(position);
      }
    }
    if (positions.empty()) return -1;
    if (!edgeBin.is_open()) {
      edgeBin.exceptions(std::ios::badbit|std::ios::failbit);
      edgeBin.open(dir/"edges.bin",std::ios::binary);
    }
    const size_t length = positions.size()*sizeof(Position);
    auto& views = edgeDoc["bufferViews"];
    const size_t viewIndex = views.size();
    views.push_back({{"buffer",0},{"byteOffset",edgeBytes},{"byteLength",length},{"target",34962}});
    edgeBin.write(reinterpret_cast<const char*>(positions.data()),length);
    edgeBytes += length;
    auto& accessors = edgeDoc["accessors"];
    const size_t accessor = accessors.size();
    accessors.push_back({{"bufferView",viewIndex},{"componentType",5126},{"count",positions.size()},
                         {"type","VEC3"},{"min",low},{"max",high}});
    auto& edgeGeometryMeshes = edgeDoc["meshes"];
    cached->second = static_cast<int>(edgeGeometryMeshes.size());
    edgeGeometryMeshes.push_back({{"primitives",Json::array({{{"mode",1},{"attributes",{{"POSITION",accessor}}}}})}});
    return cached->second;
  }

  std::pair<int,int> node(SUEntitiesRef entities, SUMaterialRef inherited, Json item, size_t depth) {
    if (depth>512) throw std::runtime_error("Component nesting exceeds 512");
    Json edgeItem = item;
    int mesh=geometry(entities,inherited);
    if (mesh>=0) item["mesh"]=mesh;
    const int edgeMesh = edgeGeometry(entities);
    if (edgeMesh>=0) edgeItem["mesh"] = edgeMesh;
    Json children=Json::array();
    Json edgeChildren=Json::array();
    auto addDefinition = [&](SUComponentDefinitionRef def, const SUTransformation& transform, SUMaterialRef mat, std::string name) {
      SUEntitiesRef nested{};
      CHECK(SUComponentDefinitionGetEntities(def,&nested));
      std::vector<double> matrix(transform.values,transform.values+16);
      double w=matrix[15];
      if (w==0) throw std::runtime_error("Invalid instance transform");
      for (auto& value:matrix) value/=w;
      if (name.empty()) name=label(def,SUComponentDefinitionGetName);
      auto [child,edgeChild]=node(nested,mat.ptr?mat:inherited,{{"matrix",matrix},{"name",name}},depth+1);
      if (child>=0) children.push_back(child);
      if (edgeChild>=0) edgeChildren.push_back(edgeChild);
      return child;
    };
    auto instance = [&](SUComponentInstanceRef inst) {
      auto drawing=SUComponentInstanceToDrawingElement(inst);
      if (!visible(drawing)) return;
      SUMaterialRef mat{};
      SUDrawingElementGetMaterial(drawing,&mat);
      SUComponentDefinitionRef def{};
      SUTransformation transform{};
      CHECK(SUComponentInstanceGetDefinition(inst,&def));
      CHECK(SUComponentInstanceGetTransform(inst,&transform));
      addDefinition(def,transform,mat,label(inst,SUComponentInstanceGetName));
    };
    for (auto group:list<SUGroupRef>(entities,SUEntitiesGetNumGroups,SUEntitiesGetGroups)) instance(SUGroupToComponentInstance(group));
    for (auto inst:list<SUComponentInstanceRef>(entities,SUEntitiesGetNumInstances,SUEntitiesGetInstances)) instance(inst);
    for (auto image:list<SUImageRef>(entities,SUEntitiesGetNumImages,SUEntitiesGetImages)) {
      if (!visible(SUImageToDrawingElement(image))) continue;
      SUComponentDefinitionRef def{};
      SUTransformation transform{};
      CHECK(SUImageGetDefinition(image,&def));
      CHECK(SUImageGetTransform(image,&transform));
      auto name=label(image,SUImageGetName);
      if (addDefinition(def,transform,{},name)<0) warnings.insert("未能映射图像对象：" + name);
    }
    int modelNode = -1, edgeNode = -1;
    if (mesh>=0 || !children.empty()) {
      if (!children.empty()) item["children"]=std::move(children);
      modelNode = append("nodes",std::move(item));
    }
    if (edgeMesh>=0 || !edgeChildren.empty()) {
      if (!edgeChildren.empty()) edgeItem["children"]=std::move(edgeChildren);
      auto& nodes = edgeDoc["nodes"];
      edgeNode = static_cast<int>(nodes.size());
      nodes.push_back(std::move(edgeItem));
    }
    return {modelNode,edgeNode};
  }
public:
  explicit Exporter(fs::path folder):dir(std::move(folder)) { bin.exceptions(std::ios::badbit|std::ios::failbit); }
  void write(SUModelRef model) {
    SURenderingOptionsRef options{};
    CHECK(SUModelGetRenderingOptions(model,&options));
    SUTypedValueRef color{};
    CHECK(SUTypedValueCreate(&color));
    if (SURenderingOptionsGetValue(options,"FaceFrontColor",&color)==SU_ERROR_NONE) SUTypedValueGetColor(color,&frontColor);
    if (SURenderingOptionsGetValue(options,"FaceBackColor",&color)==SU_ERROR_NONE) SUTypedValueGetColor(color,&backColor);
    SUTypedValueRelease(&color);
    SUEntitiesRef root{};
    CHECK(SUModelGetEntities(model,&root));
    auto [scene,edgeScene]=node(root,{},{{"matrix",{.0254,0,0,0,0,0,-.0254,0,0,.0254,0,0,0,0,0,1}}},0);
    if (scene<0) throw std::runtime_error("No visible mesh");
    bin.close();
    doc["asset"]={{"version","2.0"},{"generator","Yian SKP 0.5.3"}};
    doc["scene"]=0; doc["scenes"]=Json::array({{{"nodes",{scene}}}});
    doc["extras"]={{"warnings",warnings},{"triangles",triangles}};
    std::ofstream manifest(dir/"scene.gltf",std::ios::binary);
    manifest.exceptions(std::ios::badbit|std::ios::failbit);
    manifest << doc.dump(); manifest.close();
    if (edgeScene>=0) {
      edgeBin.close();
      edgeDoc["asset"] = {{"version","2.0"}};
      edgeDoc["scene"] = 0;
      edgeDoc["scenes"] = Json::array({{{"nodes",{edgeScene}}}});
      edgeDoc["buffers"] = Json::array({{{"uri","edges.bin"},{"byteLength",edgeBytes}}});
      std::ofstream edgeManifest(dir/"edges.gltf",std::ios::binary);
      edgeManifest.exceptions(std::ios::badbit|std::ios::failbit);
      edgeManifest << edgeDoc.dump();
      edgeManifest.close();
    }
  }
};

int wmain(int argc, wchar_t** argv) {
  if (argc!=3 && argc!=4) return 2;
  // Electron holds the write end. The OS also closes it if the parent crashes.
  if (argc==4 && std::wstring(argv[3])==L"--parent-pipe") {
    std::thread([] { char command; DWORD read=0; ReadFile(GetStdHandle(STD_INPUT_HANDLE),&command,1,&read,nullptr); ExitProcess(2); }).detach();
  }
  SUInitialize();
  SUModelRef model{};
  int status=0;
  try {
    SUModelLoadStatus loaded{};
    CHECK(SUModelCreateFromFileWithStatus(&model,fs::path(argv[1]).u8string().c_str(),&loaded));
    if (loaded!=SUModelLoadStatus_Success) throw std::runtime_error("Unsupported newer SKP version");
    std::cout << "geometry" << std::endl;
    Exporter(fs::path(argv[2])).write(model);
  } catch (const std::exception& e) { std::cerr << e.what() << std::endl; status=1; }
  if (model.ptr) SUModelRelease(&model);
  SUTerminate();
  return status;
}
